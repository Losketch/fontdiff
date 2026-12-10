const MAX_DIMENSION = 4096;
const MAX_PIXELS = 4 * 1024 * 1024;
const PADDING = 16;
const COLORS = { old: [36, 87, 191], new: [188, 53, 69], shared: [38, 34, 42] };

// One CSS pixel equals one raster pixel. Both fonts use the same baseline,
// origin and canvas dimensions, including overhangs and multiline spacing.
export function rasterizeText(text, size, families) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (text.length > 1000 || lines.length > 30) {
        throw new RangeError('Use at most 1,000 characters and 30 lines.');
    }
    const measure = document.createElement('canvas').getContext('2d');
    let left = 0, right = 0, ascent = size, descent = size * 0.25;
    for (const family of families) {
        setTextStyle(measure, size, family);
        for (const line of lines) {
            const metrics = measure.measureText(line);
            left = Math.max(left, metrics.actualBoundingBoxLeft || 0);
            right = Math.max(right, metrics.width, metrics.actualBoundingBoxRight || 0);
            ascent = Math.max(ascent, metrics.actualBoundingBoxAscent || 0, metrics.fontBoundingBoxAscent || 0);
            descent = Math.max(descent, metrics.actualBoundingBoxDescent || 0, metrics.fontBoundingBoxDescent || 0);
        }
    }
    const lineHeight = Math.ceil(ascent + descent + size * 0.15);
    const width = Math.ceil(left + right) + PADDING * 2;
    const height = Math.ceil(ascent + descent) + (lines.length - 1) * lineHeight + PADDING * 2;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
        throw new RangeError('The preview is too large. Reduce the text or font size.');
    }
    const masks = families.map(family => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        setTextStyle(ctx, size, family);
        lines.forEach((line, i) => ctx.fillText(line, PADDING + left, PADDING + ascent + i * lineHeight));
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
