import { rasterizeText, paintComparison } from '../visual-renderer.js';

const SLOTS = ['old', 'new'];

export function initVisualTab() {
    const text = document.getElementById('visual-text');
    const size = document.getElementById('visual-size');
    const mode = document.getElementById('visual-mode');
    const workspace = document.getElementById('visual-workspace');
    const status = document.getElementById('visual-status');
    const area = document.getElementById('visual-canvas-area');
    const canvas = document.getElementById('visual-canvas');
    const stats = document.getElementById('visual-stats');
    const entries = { old: null, new: null };
    let active = false, fonts = null, nextFamily = 0, frame = 0;
    let raster = null, rasterKey = null, paintedMode = null;

    function clearPreview() {
        raster = null;
        rasterKey = null;
        paintedMode = null;
        canvas.width = canvas.height = 0;
        area.hidden = true;
        stats.textContent = '';
    }

    function release(slot) {
        const entry = entries[slot];
        if (entry?.face) document.fonts.delete(entry.face);
        entries[slot] = null;
    }

    function loadFace(slot, bytes) {
        const family = `FontDiffPreview${++nextFamily}`;
        const entry = { bytes, family, face: null, status: 'loading' };
        entries[slot] = entry;
        Promise.resolve().then(() => new FontFace(family, bytes).load()).then(face => {
            if (entries[slot] !== entry) return;
            document.fonts.add(face);
            entry.face = face;
            entry.status = 'ready';
            refresh();
        }).catch(error => {
            if (entries[slot] !== entry) return;
            console.error(error);
            entry.status = 'failed';
            refresh();
        });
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
            if (!entries[slot]) loadFace(slot, fonts[slot].bytes);
        }
        if (SLOTS.some(slot => entries[slot].status === 'failed')) {
            status.textContent = 'Unable to load a font for preview.';
            clearPreview();
            return;
        }
        if (!SLOTS.every(slot => entries[slot].status === 'ready')) {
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
            if (active && SLOTS.every(slot => entries[slot]?.status === 'ready')) draw();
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
        const key = JSON.stringify([value, px, ...SLOTS.map(slot => entries[slot].family)]);
        try {
            if (key !== rasterKey) {
                raster = rasterizeText(value, px, SLOTS.map(slot => entries[slot].family));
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
            fonts = nextFonts;
            active = visible;
            for (const slot of SLOTS) {
                if (entries[slot] && entries[slot].bytes !== fonts[slot]?.bytes) {
                    release(slot);
                    clearPreview();
                }
            }
            if (active) refresh();
        },
        setText(value) {
            text.value = value;
            schedule();
        },
        dispose() {
            active = false;
            if (frame) cancelAnimationFrame(frame);
            for (const slot of SLOTS) release(slot);
            clearPreview();
        },
    };
}
