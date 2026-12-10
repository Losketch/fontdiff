import { isScalar } from '../fonts/map-data.js';

const TABS = ['load', 'diff', 'visual', 'map', 'info'];

export function normalizeRoute({ tab, slot, cp } = {}) {
    if (!TABS.includes(tab)) return { tab: 'load' };
    if (!['diff', 'visual', 'map'].includes(tab)) return { tab };
    const route = { tab };
    if (slot === 'old' || slot === 'new') route.slot = slot;
    if (isScalar(cp)) {
        route.cp = cp;
        if (!route.slot) route.slot = 'old';
    }
    return route;
}

export function parseRoute(hash) {
    const [tab, query = ''] = hash.replace(/^#/, '').split('?');
    const params = new URLSearchParams(query);
    const cp = params.get('cp');
    return normalizeRoute({ tab, slot: params.get('font'), cp: /^[0-9a-f]{1,6}$/i.test(cp ?? '') ? Number.parseInt(cp, 16) : null });
}

export function formatRoute(location) {
    const { tab, slot, cp } = normalizeRoute(location);
    const params = new URLSearchParams();
    if (slot) params.set('font', slot);
    if (cp !== undefined) params.set('cp', cp.toString(16).toUpperCase().padStart(4, '0'));
    return `#${tab}${params.size ? `?${params}` : ''}`;
}

export function singleCodepoint(text) {
    const chars = [...text];
    return chars.length === 1 && isScalar(chars[0].codePointAt(0)) ? chars[0].codePointAt(0) : null;
}
