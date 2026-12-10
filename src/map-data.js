import { BLOCKS } from './unicode-blocks.js';

export const MAP_PAGE_SIZE = 500;
export const UNDEFINED_BLOCK = -1;

export function isScalar(cp) {
    return Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF && !(cp >= 0xD800 && cp <= 0xDFFF);
}

export function formatCodepoint(cp) {
    return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function parseCodepoint(value) {
    const text = [...value].length === 1 ? value : value.trim();
    const explicit = /^(?:U\+|0x|\$)([0-9a-f]{1,6})$/i.exec(text);
    let cp;
    if (explicit) cp = Number.parseInt(explicit[1], 16);
    else if ([...text].length === 1) cp = text.codePointAt(0);
    else if (/^[0-9a-f]{2,6}$/i.test(text)) cp = Number.parseInt(text, 16);
    return isScalar(cp) ? cp : null;
}

// The Worker supplies sorted, unique codepoint/GID pairs. Keep only offsets
// into that typed array; a group may contain several disjoint ranges (No_Block).
export function groupMappings(pairs) {
    if (!(pairs instanceof Uint32Array) || pairs.length % 2) throw new TypeError('Invalid font map data.');
    const groups = new Map();
    let block = 0;
    for (let offset = 0; offset < pairs.length; offset += 2) {
        const cp = pairs[offset];
        if (!isScalar(cp) || pairs[offset + 1] === 0 || (offset && cp <= pairs[offset - 2])) {
            throw new TypeError('Invalid font map data.');
        }
        while (block < BLOCKS.length && BLOCKS[block][1] < cp) block++;
        const id = block < BLOCKS.length && BLOCKS[block][0] <= cp ? block : UNDEFINED_BLOCK;
        if (!groups.has(id)) groups.set(id, { id, name: id === UNDEFINED_BLOCK ? 'Undefined Characters' : BLOCKS[id][2], offsets: [] });
        groups.get(id).offsets.push(offset);
    }
    return [...groups.values()].sort((a, b) => a.id - b.id);
}

export function locateCodepoint(pairs, groups, cp) {
    if (!isScalar(cp)) return null;
    // Each group is sorted even when its codepoints are not contiguous.
    for (const group of groups) {
        let lo = 0, hi = group.offsets.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (pairs[group.offsets[mid]] < cp) lo = mid + 1;
            else hi = mid;
        }
        if (lo < group.offsets.length && pairs[group.offsets[lo]] === cp) {
            return { group, index: lo, page: Math.floor(lo / MAP_PAGE_SIZE), gid: pairs[group.offsets[lo] + 1] };
        }
    }
    return null;
}

// Binary search the sorted cmap directly when no block/page lookup is needed.
export function lookupGid(pairs, cp) {
    if (!isScalar(cp)) return null;
    let lo = 0, hi = pairs.length / 2;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (pairs[mid * 2] < cp) lo = mid + 1;
        else hi = mid;
    }
    return pairs[lo * 2] === cp ? pairs[lo * 2 + 1] : null;
}
