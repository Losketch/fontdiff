// Shared, lazy browser font resources for the Visual and Map workspaces.
export function createFontFaces(onChange) {
    const entries = { old: null, new: null };
    let sequence = 0;

    function release(slot) {
        const entry = entries[slot];
        entries[slot] = null;
        if (entry?.face) document.fonts.delete(entry.face);
    }

    return {
        sync(fonts) {
            for (const slot of Object.keys(entries)) {
                if (entries[slot] && entries[slot].bytes !== fonts[slot]?.bytes) release(slot);
            }
        },
        get(slot) { return entries[slot]; },
        load(slot, bytes) {
            if (entries[slot]?.bytes === bytes) return entries[slot];
            release(slot);
            const entry = { bytes, family: `FontDiffPreview${++sequence}`, face: null, status: 'loading' };
            entries[slot] = entry;
            Promise.resolve().then(() => new FontFace(entry.family, bytes).load()).then(face => {
                if (entries[slot] !== entry) return;
                document.fonts.add(face);
                entry.face = face;
                entry.status = 'ready';
                onChange();
            }, error => {
                if (entries[slot] !== entry) return;
                console.error(error);
                entry.status = 'failed';
                onChange();
            });
            return entry;
        },
        dispose() {
            for (const slot of Object.keys(entries)) release(slot);
        },
    };
}
