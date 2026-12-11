import '@material/web/checkbox/checkbox.js';
import { rasterizeText, paintComparison } from './renderer.js';
import { createTiledPreview } from './tiled-preview.js';
import { singleCodepoint } from '../../app/navigation.js';
import { getLocale, t } from '../../preferences/i18n.js';

const SLOTS = ['old', 'new'];

export function initVisualTab({ faces, onMap, onDiff, onLocation }) {
    const text = document.getElementById('visual-text');
    const size = document.getElementById('visual-size');
    const preview = document.getElementById('visual-preview');
    const wrap = document.getElementById('visual-wrap');
    const fontChecks = [...document.querySelectorAll('#visual-workspace [data-visual-slot]')];
    const offsets = ['x', 'y'].map(axis => ({
        slider: document.getElementById(`visual-${axis}`),
        input: document.getElementById(`visual-${axis}-value`),
        value: 0,
    }));
    const reset = document.getElementById('visual-reset-position');
    const visible = new Set(SLOTS);

    const workspace = document.getElementById('visual-workspace');
    const status = document.getElementById('visual-status');
    const area = document.getElementById('visual-canvas-area');
    const canvas = document.getElementById('visual-canvas');
    const tiled = createTiledPreview(area, document.getElementById('visual-tiled-canvas'));
    const stats = document.getElementById('visual-stats');
    const notice = document.getElementById('visual-preview-notice');
    let routeSlot = 'old';
    const locationControls = document.getElementById('visual-location');
    const locationButtons = [...locationControls.querySelectorAll('[data-location-action]')];
    let processingAvailable = false;
    let freeText = text.value || text.getAttribute('value') || '';

    function location() {
        const cp = singleCodepoint(text.value ?? '');
        return cp === null ? { tab: 'visual' } : { tab: 'visual', slot: routeSlot, cp };
    }

    function refreshLocation() {
        const route = location();
        locationControls.hidden = route.cp === undefined;
        for (const button of locationButtons) {
            const { locationSlot: slot, locationAction: action } = button.dataset;
            button.disabled = !processingAvailable || (action === 'map'
                ? fonts?.[slot]?.status !== 'ready'
                : !SLOTS.every(key => fonts?.[key]?.status === 'ready'));
        }
    }
    let active = false, fonts = null, frame = 0;
    let raster = null, rasterKey = null, paintedMode = null;

    function clearPreview() {
        raster = null;
        rasterKey = null;
        paintedMode = null;
        canvas.width = canvas.height = 0;
        area.hidden = true;
        stats.textContent = '';
        notice.hidden = true;
        notice.textContent = '';
        canvas.hidden = false;
        tiled.clear();
    }

    function updateFontRows() {
        for (const checkbox of fontChecks) {
            const slot = checkbox.dataset.visualSlot;
            document.getElementById(`visual-name-${slot}`).textContent = fonts?.[slot]?.file?.name || '';
            checkbox.checked = visible.has(slot);
            checkbox.disabled = visible.size === 1 && visible.has(slot);
            checkbox.closest('label').classList.toggle('is-visible', checkbox.checked);
        }
    }

    function refresh() {
        if (!active) return;
        refreshLocation();
        const ready = SLOTS.every(slot => fonts?.[slot]?.status === 'ready');
        workspace.hidden = !ready;
        updateFontRows();
        if (!ready) {
            status.textContent = t('visual.loadTwo');
            clearPreview();
            return;
        }
        for (const slot of SLOTS) {
            faces.load(slot, fonts[slot].bytes);
        }
        if (SLOTS.some(slot => faces.get(slot).status === 'failed')) {
            status.textContent = t('visual.fontLoadError');
            clearPreview();
            return;
        }
        if (!SLOTS.every(slot => faces.get(slot).status === 'ready')) {
            status.textContent = t('visual.loading');
            clearPreview();
            return;
        }
        status.textContent = '';
        schedule();
    }

    function schedule() {
        if (!active || frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            if (active && !workspace.hidden && SLOTS.every(slot => faces.get(slot)?.status === 'ready')) draw();
        });
    }

    function draw() {
        const px = Number(size.value) || 48;
        const value = text.value ?? '';
        const view = visible.size === 2 ? 'overlay' : [...visible][0];
        const [x, y] = offsets.map(control => control.value);
        const wrapWidth = wrap.checked ? Math.max(1, preview.clientWidth - 2) : Infinity;
        document.getElementById('visual-size-value').textContent = t('visual.sizePx', { size: px });
        if (!value.length) {
            clearPreview();
            status.textContent = t('visual.enterText');
            return;
        }
        const key = JSON.stringify([value, px, x, y, wrapWidth, ...SLOTS.map(slot => faces.get(slot).family)]);
        try {
            if (key !== rasterKey) {
                raster = rasterizeText(value, px, SLOTS.map(slot => faces.get(slot).family), { x, y, wrapWidth });
                rasterKey = key;
                paintedMode = null;
            }
            notice.hidden = !raster.tiled;
            notice.textContent = raster.tiled ? t('visual.previewTiled') : '';
            if (raster.stats) {
                const { union, shared, oldOnly, newOnly, changed, coverageDelta, coverageUnion } = raster.stats;
                stats.textContent = union
                    ? t('visual.stats', {
                        changed: changed.toLocaleString(getLocale()), union: union.toLocaleString(getLocale()),
                        percent: (changed / union * 100).toFixed(2), coverage: (coverageDelta / coverageUnion * 100).toFixed(2),
                        originalOnly: oldOnly.toLocaleString(getLocale()), newOnly: newOnly.toLocaleString(getLocale()), shared: shared.toLocaleString(getLocale()),
                    })
                    : t('visual.noPixels');
            } else stats.textContent = '';
            area.hidden = false;
            if (raster.tiled) {
                canvas.width = canvas.height = 0;
                canvas.hidden = true;
                tiled.show(raster, view);
            } else {
                tiled.clear();
                canvas.hidden = false;
                if (paintedMode !== view) paintComparison(canvas, raster, view);
            }
            paintedMode = view;
            status.textContent = '';
        } catch (error) {
            clearPreview();
            notice.hidden = false;
            notice.textContent = error instanceof RangeError && error.code ? t(`visual.${error.code}`) : t('visual.unableRender');
            if (!(error instanceof RangeError)) console.error(error);
        }
    }

    function updateLocation() {
        const route = location();
        if (route.cp === undefined) freeText = text.value ?? '';
        refreshLocation();
        onLocation(route);
    }
    text.addEventListener('input', () => { updateLocation(); schedule(); });
    for (const button of locationButtons) {
        button.addEventListener('click', () => {
            const { cp } = location();
            if (cp === undefined || button.disabled) return;
            const { locationSlot: slot, locationAction: action } = button.dataset;
            routeSlot = slot;
            onLocation(location());
            (action === 'map' ? onMap : onDiff)(slot, cp);
        });
    }
    size.addEventListener('input', () => {
        document.getElementById('visual-size-value').textContent = t('visual.sizePx', { size: size.value });
        schedule();
    });
    for (const checkbox of fontChecks) {
        checkbox.addEventListener('change', () => {
            const slot = checkbox.dataset.visualSlot;
            if (checkbox.checked) visible.add(slot);
            else if (visible.size > 1) visible.delete(slot);
            if (visible.size === 1) {
                routeSlot = [...visible][0];
                updateLocation();
            }
            updateFontRows();
            schedule();
        });
    }
    function setOffset(control, value) {
        control.value = Math.max(-256, Math.min(256, Math.round(value)));
        control.slider.value = control.value;
        control.input.value = String(control.value);
        schedule();
    }
    for (const control of offsets) {
        control.slider.addEventListener('input', () => setOffset(control, Number(control.slider.value)));
        control.input.addEventListener('input', () => {
            const value = control.input.valueAsNumber;
            if (Number.isInteger(value) && value >= -256 && value <= 256) {
                control.value = value;
                control.slider.value = value;
                schedule();
            }
        });
        control.input.addEventListener('change', () => setOffset(control,
            Number.isFinite(control.input.valueAsNumber) ? control.input.valueAsNumber : control.value));
    }
    reset.addEventListener('click', () => offsets.forEach(control => setOffset(control, 0)));
    wrap.addEventListener('change', schedule);
    let lastWidth = 0;
    const observer = new ResizeObserver(() => {
        const width = preview.clientWidth;
        if (width === lastWidth) return;
        lastWidth = width;
        if (wrap.checked && width > 0) schedule();
    });
    observer.observe(preview);

    return {
        render(nextFonts, visible, available) {
            processingAvailable = available;
            if (SLOTS.some(slot => fonts?.[slot]?.bytes !== nextFonts[slot]?.bytes)) clearPreview();
            fonts = nextFonts;
            active = visible;
            if (active) refresh();
            else tiled.clear();
        },
        location,
        setLocation(route) {
            text.value = route.cp === undefined ? freeText : String.fromCodePoint(route.cp);
            if (route.slot) {
                routeSlot = route.slot;
                if (!visible.has(route.slot)) {
                    visible.clear();
                    visible.add(route.slot);
                    updateFontRows();
                }
            }
            schedule();
        },
        dispose() {
            active = false;
            observer.disconnect();
            tiled.dispose();
            if (frame) cancelAnimationFrame(frame);
            clearPreview();
        },
    };
}
