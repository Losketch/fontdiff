import { rasterizeText, paintComparison } from '../visual-renderer.js';

const SLOTS = ['old', 'new'];

export function initVisualTab(faces) {
    const text = document.getElementById('visual-text');
    const size = document.getElementById('visual-size');
    const mode = document.getElementById('visual-mode');
    const workspace = document.getElementById('visual-workspace');
    const status = document.getElementById('visual-status');
    const area = document.getElementById('visual-canvas-area');
    const canvas = document.getElementById('visual-canvas');
    const stats = document.getElementById('visual-stats');
    let active = false, fonts = null, frame = 0;
    let raster = null, rasterKey = null, paintedMode = null;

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
        const ready = SLOTS.every(slot => fonts?.[slot]?.status === 'ready');
        workspace.hidden = !ready;
        if (!ready) {
            status.textContent = 'Load two fonts to compare them.';
            clearPreview();
            return;
        }
        for (const slot of SLOTS) {
            faces.load(slot, fonts[slot].bytes);
        }
        if (SLOTS.some(slot => faces.get(slot).status === 'failed')) {
            status.textContent = 'Unable to load a font for preview.';
            clearPreview();
            return;
        }
        if (!SLOTS.every(slot => faces.get(slot).status === 'ready')) {
            status.textContent = 'Loading fonts…';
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
        document.getElementById('visual-size-value').textContent = `${px} px`;
        if (!value.length) {
            clearPreview();
            status.textContent = 'Enter text to compare.';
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
                    ? `Different pixels: ${changed.toLocaleString()} / ${union.toLocaleString()} (${(changed / union * 100).toFixed(2)}%) · Alpha coverage difference: ${(coverageDelta / coverageUnion * 100).toFixed(2)}% · A only: ${oldOnly.toLocaleString()} · B only: ${newOnly.toLocaleString()} · Shared: ${shared.toLocaleString()}`
                    : 'No visible pixels in the sample.';
            }
            if (paintedMode !== view) {
                paintComparison(canvas, raster, view);
                paintedMode = view;
            }
            area.hidden = false;
            status.textContent = '';
        } catch (error) {
            clearPreview();
            status.textContent = error instanceof RangeError ? error.message : 'Unable to render the preview.';
            if (!(error instanceof RangeError)) console.error(error);
        }
    }

    text.addEventListener('input', schedule);
    size.addEventListener('input', () => {
        document.getElementById('visual-size-value').textContent = `${size.value} px`;
        schedule();
    });
    mode.addEventListener('change', schedule);

    return {
        render(nextFonts, visible) {
            if (SLOTS.some(slot => fonts?.[slot]?.bytes !== nextFonts[slot]?.bytes)) clearPreview();
            fonts = nextFonts;
            active = visible;
            if (active) refresh();
        },
        setText(value) {
            text.value = value;
            schedule();
        },
        dispose() {
            active = false;
            if (frame) cancelAnimationFrame(frame);
            clearPreview();
        },
    };
}
