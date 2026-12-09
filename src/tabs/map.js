import { MAP_PAGE_SIZE, formatCodepoint, groupMappings, locateCodepoint, parseCodepoint } from '../map-data.js';
import { BLOCKS, UNICODE_VERSION } from '../unicode-blocks.js';

const SLOTS = ['old', 'new'];
const byId = id => document.getElementById(`map-${id}`);

export function initMapTab({ client, faces, onPreview }) {
    const fontSelect = byId('font');
    const status = byId('status');
    const workspace = byId('workspace');
    const blocks = byId('blocks');
    const grid = byId('grid');
    const search = byId('search');
    const find = byId('find');
    const notice = byId('notice');
    const previous = byId('previous');
    const next = byId('next');
    const preview = byId('preview');
    const entries = { old: null, new: null };
    let fonts = {}, active = false, workerReady = false, workerFailed = false;
    let slot = null, pending = null, disposed = false;
    let displayedEntry = null, displayedGroup = null, displayedPage = -1, displayedFace = null;

    function entryFor(selectedSlot) { return entries[selectedSlot]; }

    function resetView() {
        blocks.replaceChildren();
        grid.replaceChildren();
        displayedEntry = displayedGroup = displayedFace = null;
        displayedPage = -1;
        notice.textContent = '';
        byId('selection').hidden = true;
    }

    function start(entry) {
        // At most one map request in flight; rapid font replacements do not
        // enqueue every intermediate font behind a running comparison.
        pending = entry;
        entry.status = 'loading';
        client.fontMap(entry.bytes).then(pairs => {
            if (entryFor(entry.slot) !== entry) return;
            entry.pairs = pairs;
            entry.groups = groupMappings(pairs);
            entry.group = entry.groups[0] ?? null;
            entry.status = 'ready';
        }).catch(error => {
            if (entryFor(entry.slot) !== entry) return;
            console.error(error);
            entry.status = 'failed';
        }).finally(() => {
            pending = null;
            refresh();
        });
    }

    function refresh() {
        if (!active || disposed) return;
        const selected = slot ?? SLOTS.find(key => entries[key]) ?? 'old';
        if (slot === null && entries[selected]) slot = selected;
        if (fontSelect.value !== selected) fontSelect.value = selected;
        const entry = entries[selected];
        const file = fonts[selected]?.file;
        byId('filename').textContent = file?.name ?? '';
        if (entry && workerReady && entry.status === 'idle' && !pending) start(entry);
        const ready = entry?.status === 'ready';
        workspace.hidden = !ready;
        if (!ready) {
            resetView();
            status.textContent = !entry ? 'Load a font to browse its Unicode map.'
                : workerFailed ? 'Font processing is unavailable.'
                : entry.status === 'failed' ? 'Unable to read the Unicode map.'
                : 'Reading Unicode mappings…';
            return;
        }
        const face = faces.load(selected, entry.bytes);
        status.textContent = `${(entry.pairs.length / 2).toLocaleString()} mapped characters · Unicode ${UNICODE_VERSION}`;
        byId('render-status').textContent = face.status === 'failed' ? 'Font preview unavailable. Unicode mappings are still shown.'
            : face.status === 'loading' ? 'Loading font preview…' : '';
        const hasGroup = Boolean(entry.group);
        byId('browser').hidden = !hasGroup;
        byId('empty').hidden = hasGroup;
        search.disabled = find.disabled = !hasGroup;
        if (displayedEntry !== entry) {
            resetView();
            for (const group of entry.groups) {
                const button = document.createElement('md-text-button');
                button.dataset.block = String(group.id);
                button.textContent = `${group.name} (${group.offsets.length.toLocaleString()})`;
                button.addEventListener('click', () => {
                    entry.group = group;
                    entry.page = 0;
                    entry.selected = null;
                    notice.textContent = '';
                    refresh();
                });
                blocks.append(button);
            }
            displayedEntry = entry;
        }
        if (!hasGroup) return;
        const group = entry.group;
        if (displayedGroup !== group) {
            for (const button of blocks.children) {
                const selected = button.dataset.block === String(group.id);
                if (selected) button.setAttribute('aria-current', 'true');
                else button.removeAttribute('aria-current');
            }
        }
        const page = entry.page;
        const faceKey = face.status === 'ready' ? face.family : null;
        if (displayedGroup !== group || displayedPage !== page || displayedFace !== faceKey) {
            renderPage(entry, faceKey);
            displayedGroup = group;
            displayedPage = page;
            displayedFace = faceKey;
        }
        updateSelection(entry);
    }

    function renderPage(entry, family) {
        const group = entry.group;
        const start = entry.page * MAP_PAGE_SIZE;
        const end = Math.min(start + MAP_PAGE_SIZE, group.offsets.length);
        const range = BLOCKS[group.id];
        byId('block-title').textContent = range ? `${group.name} (${formatCodepoint(range[0])}–${formatCodepoint(range[1])})` : group.name;
        byId('page-label').textContent = `${start + 1}–${end} of ${group.offsets.length.toLocaleString()}`;
        const pages = Math.ceil(group.offsets.length / MAP_PAGE_SIZE);
        byId('page-jump').hidden = pages <= 1;
        byId('page').max = String(pages);
        byId('page').value = String(entry.page + 1);
        previous.disabled = start === 0;
        next.disabled = end === group.offsets.length;
        const fragment = document.createDocumentFragment();
        for (let index = start; index < end; index++) {
            const offset = group.offsets[index];
            const cp = entry.pairs[offset], gid = entry.pairs[offset + 1];
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'map-glyph';
            button.dataset.cp = String(cp);
            button.setAttribute('aria-label', `${formatCodepoint(cp)}, GID ${gid}`);
            button.setAttribute('aria-pressed', String(entry.selected === cp));
            const glyph = document.createElement('span');
            glyph.className = 'map-glyph-preview';
            glyph.setAttribute('aria-hidden', 'true');
            glyph.textContent = family ? String.fromCodePoint(cp) : '—';
            if (family) glyph.style.fontFamily = `"${family}"`;
            const label = document.createElement('span');
            label.textContent = formatCodepoint(cp);
            button.append(glyph, label);
            button.addEventListener('click', () => {
                entry.selected = cp;
                notice.textContent = '';
                updateSelection(entry);
            });
            fragment.append(button);
        }
        grid.replaceChildren(fragment);
        grid.scrollTop = 0;
    }

    function updateSelection(entry) {
        const cp = entry.selected;
        for (const button of grid.children) button.setAttribute('aria-pressed', String(Number(button.dataset.cp) === cp));
        const found = cp === null ? null : locateCodepoint(entry.pairs, entry.groups, cp);
        byId('selection').hidden = !found;
        if (!found) return;
        byId('selected-codepoint').textContent = `${formatCodepoint(cp)} · $${cp.toString(16).toUpperCase().padStart(4, '0')} · GID ${found.gid}`;
        preview.disabled = !SLOTS.every(key => fonts[key]?.status === 'ready');
    }

    function findCharacter() {
        const entry = entries[slot];
        if (entry?.status !== 'ready') return;
        const cp = parseCodepoint(search.value ?? '');
        if (cp === null) {
            notice.textContent = 'Enter a Unicode character or a hexadecimal codepoint.';
            return;
        }
        const found = locateCodepoint(entry.pairs, entry.groups, cp);
        if (!found) {
            notice.textContent = `${formatCodepoint(cp)} is not mapped in this font.`;
            return;
        }
        entry.group = found.group;
        entry.page = found.page;
        entry.selected = cp;
        notice.textContent = '';
        refresh();
        grid.querySelector(`[data-cp="${cp}"]`)?.focus();
    }

    fontSelect.addEventListener('change', () => {
        if (!SLOTS.includes(fontSelect.value)) return;
        slot = fontSelect.value;
        resetView();
        refresh();
    });
    find.addEventListener('click', findCharacter);
    search.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); findCharacter(); }
    });
    for (const [button, delta] of [[previous, -1], [next, 1]]) {
        button.addEventListener('click', () => {
            const entry = entries[slot];
            if (!entry?.group || button.disabled) return;
            entry.page += delta;
            entry.selected = null;
            notice.textContent = '';
            refresh();
        });
    }
    function jumpPage() {
        const entry = entries[slot];
        if (!entry?.group) return;
        const page = Number(byId('page').value);
        const pages = Math.ceil(entry.group.offsets.length / MAP_PAGE_SIZE);
        if (!Number.isInteger(page) || page < 1 || page > pages) {
            notice.textContent = `Enter a page number from 1 to ${pages}.`;
            return;
        }
        entry.page = page - 1;
        entry.selected = null;
        notice.textContent = '';
        refresh();
    }
    byId('go').addEventListener('click', jumpPage);
    byId('page').addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); jumpPage(); }
    });
    preview.addEventListener('click', () => {
        const cp = entries[slot]?.selected;
        if (cp != null && !preview.disabled) onPreview(cp);
    });
    initResizer(byId('browser'), byId('sidebar'), byId('resizer'));

    return {
        render(nextFonts, visible, ready, failed) {
            fonts = nextFonts;
            active = visible;
            workerReady = ready;
            workerFailed = failed;
            for (const key of SLOTS) {
                const bytes = fonts[key]?.bytes;
                if (entries[key]?.bytes !== bytes) {
                    if (displayedEntry && displayedEntry === entries[key]) resetView();
                    entries[key] = bytes ? { slot: key, bytes, status: 'idle', page: 0, selected: null } : null;
                }
            }
            refresh();
        },
        dispose() {
            disposed = true;
            entries.old = entries.new = null;
            resetView();
        },
    };
}

function initResizer(browser, sidebar, handle) {
    let drag = null;
    function resize(width) {
        const max = Math.max(150, Math.floor(browser.clientWidth / 2));
        const value = Math.round(Math.max(150, Math.min(max, width)));
        browser.style.setProperty('--map-sidebar-width', `${value}px`);
        handle.setAttribute('aria-valuemax', String(max));
        handle.setAttribute('aria-valuenow', String(value));
    }
    handle.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        drag = { x: event.clientX, width: sidebar.getBoundingClientRect().width };
        handle.setPointerCapture(event.pointerId);
        event.preventDefault();
    });
    handle.addEventListener('pointermove', event => {
        if (drag) resize(drag.width + event.clientX - drag.x);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, () => { drag = null; });
    handle.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const width = sidebar.getBoundingClientRect().width;
        resize(event.key === 'Home' ? 150 : event.key === 'End' ? browser.clientWidth / 2 : width + (event.key === 'ArrowLeft' ? -16 : 16));
    });
}
