import { rasterizeRegion, paintComparison } from './renderer.js';

const TILE_SIZE = 1024;
const OVERSCAN = 128;

// Calculate only the tiles intersecting the visible rectangle (plus a margin).
// The stage has the full logical dimensions but allocates no full-size bitmap.
export function visibleTiles(width, height, rect) {
    if (rect.right <= rect.left || rect.bottom <= rect.top) return [];
    const startX = Math.max(0, Math.floor((rect.left - OVERSCAN) / TILE_SIZE));
    const startY = Math.max(0, Math.floor((rect.top - OVERSCAN) / TILE_SIZE));
    const endX = Math.min(Math.ceil(width / TILE_SIZE), Math.ceil((rect.right + OVERSCAN) / TILE_SIZE));
    const endY = Math.min(Math.ceil(height / TILE_SIZE), Math.ceil((rect.bottom + OVERSCAN) / TILE_SIZE));
    const tiles = [];
    for (let row = startY; row < endY; row++) {
        for (let col = startX; col < endX; col++) {
            const x = col * TILE_SIZE, y = row * TILE_SIZE;
            tiles.push({ key: `${col}:${row}`, x, y, width: Math.min(TILE_SIZE, width - x), height: Math.min(TILE_SIZE, height - y) });
        }
    }
    return tiles;
}

export function createTiledPreview(area, stage) {
    let layout = null, mode = null, frame = 0;
    const canvases = new Map();

    function release(canvas) {
        canvas.width = canvas.height = 0;
        canvas.remove();
    }

    function clearTiles() {
        for (const canvas of canvases.values()) release(canvas);
        canvases.clear();
    }

    function render() {
        if (!layout || stage.hidden || area.hidden) return;
        const bounds = stage.getBoundingClientRect();
        const clip = area.getBoundingClientRect();
        const rect = {
            left: Math.max(0, clip.left + area.clientLeft, bounds.left) - bounds.left,
            top: Math.max(0, clip.top + area.clientTop, bounds.top) - bounds.top,
            right: Math.min(document.documentElement.clientWidth, clip.left + area.clientLeft + area.clientWidth, bounds.right) - bounds.left,
            bottom: Math.min(document.documentElement.clientHeight, clip.top + area.clientTop + area.clientHeight, bounds.bottom) - bounds.top,
        };
        const tiles = visibleTiles(layout.width, layout.height, rect);
        const needed = new Set(tiles.map(tile => tile.key));
        for (const [key, canvas] of canvases) {
            if (!needed.has(key)) { release(canvas); canvases.delete(key); }
        }
        for (const tile of tiles) {
            if (canvases.has(tile.key)) continue;
            const canvas = document.createElement('canvas');
            canvas.style.left = `${tile.x}px`;
            canvas.style.top = `${tile.y}px`;
            canvas.setAttribute('aria-hidden', 'true');
            paintComparison(canvas, rasterizeRegion(layout, tile), mode);
            canvases.set(tile.key, canvas);
            stage.append(canvas);
        }
    }

    function schedule() {
        if (!layout || frame) return;
        frame = requestAnimationFrame(() => { frame = 0; render(); });
    }

    function clear() {
        layout = mode = null;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        clearTiles();
        stage.hidden = true;
        stage.style.width = stage.style.height = '';
    }

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    area.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(area);

    return {
        show(nextLayout, nextMode) {
            if (layout !== nextLayout || mode !== nextMode) clearTiles();
            layout = nextLayout;
            mode = nextMode;
            stage.style.width = `${layout.width}px`;
            stage.style.height = `${layout.height}px`;
            stage.hidden = false;
            render();
        },
        clear,
        dispose() {
            observer.disconnect();
            window.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
            area.removeEventListener('scroll', schedule);
            clear();
        },
    };
}
