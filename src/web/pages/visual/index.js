import { rasterizeText, paintComparison } from './renderer.js';
import { singleCodepoint } from '../../app/navigation.js';
import { getLocale, t } from '../../preferences/i18n.js';

const SLOTS = ['old', 'new'];

export function initVisualTab({ faces, onMap, onDiff, onLocation }) {
    const text = document.getElementById('visual-text');
    const size = document.getElementById('visual-size');
    const mode = document.getElementById('visual-mode');
    const workspace = document.getElementById('visual-workspace');
    const status = document.getElementById('visual-status');
    const area = document.getElementById('visual-canvas-area');
    const canvas = document.getElementById('visual-canvas');
    const stats = document.getElementById('visual-stats');
    const font = document.getElementById('visual-font');
    const locationControls = document.getElementById('visual-location');
    const mapButton = document.getElementById('visual-map');
    const diffButton = document.getElementById('visual-diff');
    let processingAvailable = false;
    let freeText = text.value || text.getAttribute('value') || '';

    function location() {
        const cp = singleCodepoint(text.value ?? '');
        return cp === null ? { tab: 'visual' } : { tab: 'visual', slot: font.value || 'old', cp };
    }

    function refreshLocation() {
        const route = location();
        locationControls.hidden = route.cp === undefined;
        mapButton.disabled = !processingAvailable || fonts?.[route.slot]?.status !== 'ready';
        diffButton.disabled = !processingAvailable || !SLOTS.every(slot => fonts?.[slot]?.status === 'ready');
    }
    let active = false, fonts = null, frame = 0;
    let raster = null, rasterKey = null, paintedMode = null, renderedLocale = getLocale();

    function clearPreview() {
        raster = null;
        rasterKey = null;
        paintedMode = null;
        canvas.width = canvas.height = 0;
        area.hidden = true;
        stats.textContent = '';
    }

    function refresh() {
        if (!active) return;
        refreshLocation();
        const ready = SLOTS.every(slot => fonts?.[slot]?.status === 'ready');
        workspace.hidden = !ready;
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
            if (active && SLOTS.every(slot => faces.get(slot)?.status === 'ready')) draw();
        });
    }

    function draw() {
        const px = Number(size.value) || 48;
        const value = text.value ?? '';
        const view = mode.value || 'overlay';
        document.getElementById('visual-size-value').textContent = t('visual.sizePx', { size: px });
        if (!value.length) {
            clearPreview();
            status.textContent = t('visual.enterText');
            return;
        }
        const key = JSON.stringify([value, px, ...SLOTS.map(slot => faces.get(slot).family)]);
        try {
            if (key !== rasterKey) {
                raster = rasterizeText(value, px, SLOTS.map(slot => faces.get(slot).family));
                rasterKey = key;
                paintedMode = null;
                const { union, shared, oldOnly, newOnly, changed, coverageDelta, coverageUnion } = raster.stats;
                stats.textContent = union
                    ? t('visual.stats', {
                        changed: changed.toLocaleString(getLocale()), union: union.toLocaleString(getLocale()),
                        percent: (changed / union * 100).toFixed(2), coverage: (coverageDelta / coverageUnion * 100).toFixed(2),
                        originalOnly: oldOnly.toLocaleString(getLocale()), newOnly: newOnly.toLocaleString(getLocale()), shared: shared.toLocaleString(getLocale()),
                    })
                    : t('visual.noPixels');
            }
            if (paintedMode !== view) {
                paintComparison(canvas, raster, view);
                paintedMode = view;
            }
            area.hidden = false;
            status.textContent = '';
        } catch (error) {
            clearPreview();
            status.textContent = error instanceof RangeError ? error.message : t('visual.unableRender');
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
    font.addEventListener('change', updateLocation);
    mapButton.addEventListener('click', () => {
        const { slot, cp } = location();
        if (cp !== undefined && !mapButton.disabled) onMap(slot, cp);
    });
    diffButton.addEventListener('click', () => {
        const { slot, cp } = location();
        if (cp !== undefined && !diffButton.disabled) onDiff(slot, cp);
    });
    size.addEventListener('input', () => {
        document.getElementById('visual-size-value').textContent = t('visual.sizePx', { size: size.value });
        schedule();
    });
    mode.addEventListener('change', schedule);

    return {
        render(nextFonts, visible, available) {
            processingAvailable = available;
            if (renderedLocale !== getLocale()) {
                renderedLocale = getLocale();
                rasterKey = null;
            }
            if (SLOTS.some(slot => fonts?.[slot]?.bytes !== nextFonts[slot]?.bytes)) clearPreview();
            fonts = nextFonts;
            active = visible;
            if (active) refresh();
        },
        location,
        setLocation(route) {
            text.value = route.cp === undefined ? freeText : String.fromCodePoint(route.cp);
            if (route.slot) font.value = route.slot;
            schedule();
        },
        dispose() {
            active = false;
            if (frame) cancelAnimationFrame(frame);
            clearPreview();
        },
    };
}
