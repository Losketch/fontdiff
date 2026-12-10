export const CATEGORIES = [
    ['modified', 'Modified (renamed and changed)'],
    ['changed', 'Changed'],
    ['renamed', 'Renamed'],
    ['added', 'Added'],
    ['removed', 'Removed'],
];

// The selected font's actual GID, not its representative Unicode or name,
// identifies a row. GIDs from different font slots are not interchangeable.
export function locateDifference(comparison, slot, gid) {
    if (!comparison || !['old', 'new'].includes(slot) || !Number.isInteger(gid)) return null;
    for (const [key] of CATEGORIES) {
        const index = comparison.changes[key].findIndex(change => change[slot]?.gid === gid);
        if (index !== -1) return { key, index };
    }
    return null;
}
