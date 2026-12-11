const MAX_DIMENSION = 4096;
const MAX_PIXELS = 4 * 1024 * 1024;
const PADDING = 16;
const COLORS = { old: [36, 87, 191], new: [188, 53, 69], shared: [38, 34, 42] };

// Preserve explicit newlines and split on word boundaries when possible.
// Both masks must use exactly the same lines, even if advances differ.
export function wrapLines(lines, available, measureWidth) {
    if (!Number.isFinite(available)) return lines;
    const words = new Intl.Segmenter(undefined, { granularity: 'word' });
    const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const result = [];
    for (const line of lines) {
        let current = '';
        for (const { segment } of words.segment(line)) {
            if (measureWidth(current + segment) <= available) {
                current += segment;
                continue;
            }
            if (current) { result.push(current); current = ''; }
            if (measureWidth(segment) <= available) { current = segment; continue; }
            for (const { segment: char } of graphemes.segment(segment)) {
                if (current && measureWidth(current + char) > available) {
                    result.push(current);
                    current = '';
                }
                current += char;
            }
        }
        result.push(current);
    }
    return result;
}

// One CSS pixel equals one raster pixel. Positive offsets move font 2
// right/down. Expand the common bounds in both directions to avoid clipping.
export function rasterizeText(text, size, families, { x = 0, y = 0, wrapWidth = Infinity } = {}) {
    const inputLines = text.replace(/\r\n?/g, '\n').split('\n');
    if (text.length > 1000 || inputLines.length > 30) {
        throw Object.assign(new RangeError('Use at most 1,000 characters and 30 lines.'), { code: 'previewLimit' });
    }
    if (!Number.isInteger(x) || !Number.isInteger(y)) throw new RangeError('Offsets must be integers.');
    const measure = document.createElement('canvas').getContext('2d');
    const offsets = [[0, 0], [x, y]];
    function horizontalBounds(line) {
        let min = 0, max = 0;
        families.forEach((family, index) => {
            setTextStyle(measure, size, family);
            const metrics = measure.measureText(line);
            const dx = offsets[index][0];
            min = Math.min(min, dx - (metrics.actualBoundingBoxLeft || 0), dx);
            max = Math.max(max, dx + Math.max(metrics.width, metrics.actualBoundingBoxRight || 0));
        });
        return [min, max];
    }
    const lines = wrapLines(inputLines, Math.max(1, wrapWidth - PADDING * 2), line => {
        const [min, max] = horizontalBounds(line);
        return Math.ceil(max - min);
    });
    let left = 0, right = 0, ascent = size, descent = size * 0.25;
    for (const line of lines) {
        const [min, max] = horizontalBounds(line);
        left = Math.min(left, min);
        right = Math.max(right, max);
        for (const family of families) {
            setTextStyle(measure, size, family);
            const metrics = measure.measureText(line);
            ascent = Math.max(ascent, metrics.actualBoundingBoxAscent || 0, metrics.fontBoundingBoxAscent || 0);
            descent = Math.max(descent, metrics.actualBoundingBoxDescent || 0, metrics.fontBoundingBoxDescent || 0);
        }
    }
    const lineHeight = Math.ceil(ascent + descent + size * 0.15);
    const originX = PADDING - left;
    const originY = PADDING + ascent - Math.min(0, y);
    const width = Math.ceil(right - left) + PADDING * 2;
    const height = Math.ceil(ascent + descent) + (lines.length - 1) * lineHeight + Math.abs(y) + PADDING * 2;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
        throw Object.assign(new RangeError('The preview is too large. Reduce the text, font size or offset.'), { code: 'previewTooLarge' });
    }
    const masks = families.map((family, index) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        setTextStyle(ctx, size, family);
        const [dx, dy] = offsets[index];
        lines.forEach((line, i) => ctx.fillText(line, originX + dx, originY + dy + i * lineHeight));
        return ctx.getImageData(0, 0, width, height).data;
    });
    return { width, height, masks, stats: compareCoverage(...masks) };
}

function setTextStyle(ctx, size, family) {
    ctx.font = `${size}px "${family}"`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.direction = 'ltr';
    ctx.fillStyle = '#000';
}

// Compare alpha coverage, not RGB values or the chosen overlay colors.
// An entirely empty raster has no denominator and is reported separately.
export function compareCoverage(old, target) {
    let union = 0, shared = 0, oldOnly = 0, newOnly = 0, changed = 0;
    let coverageDelta = 0, coverageUnion = 0;
    for (let i = 3; i < old.length; i += 4) {
        const a = old[i], b = target[i];
        if (a || b) union++;
        if (a && b) shared++;
        else if (a) oldOnly++;
        else if (b) newOnly++;
        if (a !== b) changed++;
        coverageDelta += Math.abs(a - b);
        coverageUnion += Math.max(a, b);
    }
    return { union, shared, oldOnly, newOnly, changed, coverageDelta, coverageUnion };
}

export function paintComparison(canvas, raster, mode) {
    const { width, height, masks: [old, target] } = raster;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(width, height);
    for (let i = 0; i < pixels.data.length; i += 4) {
        const a = mode === 'new' ? 0 : old[i + 3];
        const b = mode === 'old' ? 0 : target[i + 3];
        const common = Math.min(a, b);
        const alpha = Math.max(a, b);
        if (!alpha) continue;
        for (let channel = 0; channel < 3; channel++) {
            pixels.data[i + channel] = (
                (a - common) * COLORS.old[channel] + (b - common) * COLORS.new[channel] +
                common * COLORS.shared[channel]
            ) / alpha;
        }
        pixels.data[i + 3] = alpha;
    }
    ctx.putImageData(pixels, 0, 0);
}
