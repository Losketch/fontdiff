import { groupMappings } from './map-data.js';

// Shared lazy cmap cache. At most one request is sent to the Worker at a time.
export function createFontMaps(client, onChange) {
    const entries = { old: null, new: null };
    let pending = null, disposed = false;
    return {
        sync(fonts) {
            for (const slot of Object.keys(entries)) {
                const bytes = fonts[slot]?.bytes;
                if (entries[slot]?.bytes !== bytes) {
                    entries[slot] = bytes ? { bytes, status: 'idle' } : null;
                }
            }
        },
        get(slot) { return entries[slot]; },
        ensure(slot) {
            const entry = entries[slot];
            if (disposed || pending || entry?.status !== 'idle') return entry;
            pending = entry;
            entry.status = 'loading';
            Promise.resolve().then(() => client.fontMap(entry.bytes)).then(pairs => {
                if (entries[slot] !== entry || disposed) return;
                entry.groups = groupMappings(pairs);
                entry.pairs = pairs;
                entry.status = 'ready';
            }).catch(error => {
                if (entries[slot] !== entry || disposed) return;
                console.error(error);
                entry.status = 'failed';
            }).finally(() => {
                pending = null;
                if (!disposed) onChange();
            });
            return entry;
        },
        dispose() {
            disposed = true;
            entries.old = entries.new = null;
        },
    };
}
