import '@material/web/list/list.js';
import '@material/web/list/list-item.js';
import '@material/web/divider/divider.js';
import { MAP_PAGE_SIZE, formatCodepoint, locateCodepoint, parseCodepoint } from '../../fonts/map-data.js';
import { BLOCKS, UNICODE_VERSION } from '../../fonts/unicode-blocks.js';
import { getLocale, t } from '../../preferences/i18n.js';

const SLOTS = ['old', 'new'];
const byId = id => document.getElementById(`map-${id}`);

export function initMapTab({ maps, faces, onPreview, onDiff, onLocation }) {
    const fontSelect = byId('font');
    const status = byId('status');
    const workspace = byId('workspace');
    const blocks = byId('blocks');
    const blockPanel = byId('block-panel');
    const compactLayout = window.matchMedia('(max-width: 760px)');
    const syncBlockPanel = () => { blockPanel.open = !compactLayout.matches; };
    syncBlockPanel();
    compactLayout.addEventListener('change', syncBlockPanel);
    const grid = byId('grid');
    const search = byId('search');
    const find = byId('find');
    const notice = byId('notice');
    const previous = byId('previous');
    const next = byId('next');
    const preview = byId('preview');
    let fonts = {}, active = false, workerReady = false, workerFailed = false;
    let slot = null, desired = null, appliedEntry = null;
    let displayedEntry = null, displayedGroup = null, displayedPage = -1, displayedFace = null, displayedLocale = null;

    // Navigation state belongs to this tab, not the shared cmap cache.
    const views = new WeakMap();
    function entryFor(key) {
        const data = maps.get(key);
        if (!data) return null;
        if (!views.has(data)) views.set(data, { data, group: null, page: 0, selected: null });
        return views.get(data);
    }
    const diff = byId('diff');

    function location() {
        return { tab: 'map', slot: slot ?? SLOTS.find(key => entryFor(key)), cp: desired };
    }

    function selectCodepoint(cp) {
        desired = cp;
        search.value = cp === null ? '' : formatCodepoint(cp);
        appliedEntry = entryFor(slot);
        onLocation(location());
    }

    function resetView() {
        blocks.replaceChildren();
        grid.replaceChildren();
        displayedEntry = displayedGroup = displayedFace = null;
        displayedPage = -1;
        notice.textContent = '';
        byId('selection').hidden = true;
    }

    function refresh() {
        if (!active) return;
        const selected = slot ?? SLOTS.find(key => entryFor(key)) ?? 'old';
        if (slot === null && entryFor(selected)) {
            slot = selected;
            onLocation(location());
        }
        if (fontSelect.value !== selected) fontSelect.value = selected;
        const entry = entryFor(selected);
        const file = fonts[selected]?.file;
        byId('filename').textContent = file?.name ?? '';
        if (entry && workerReady && entry.data.status === 'idle') maps.ensure(selected);
        const ready = entry?.data.status === 'ready';
        workspace.hidden = !ready;
        if (!ready) {
            resetView();
            status.textContent = !entry ? t('map.load')
                : workerFailed ? t('map.processing')
                : entry.data.status === 'failed' ? t('map.readError')
                : t('map.reading');
            return;
        }
        if (!entry.initialized) {
            entry.group = entry.data.groups[0] ?? null;
            entry.initialized = true;
        }
        const face = faces.load(selected, entry.data.bytes);
        status.textContent = t('map.mappedCharacters', { count: (entry.data.pairs.length / 2).toLocaleString(getLocale()), version: UNICODE_VERSION });
        byId('render-status').textContent = face.status === 'failed' ? t('map.previewError')
            : face.status === 'loading' ? t('map.loadingPreview') : '';
        const hasGroup = Boolean(entry.group);
        byId('browser').hidden = !hasGroup;
        byId('empty').hidden = hasGroup;
        search.disabled = find.disabled = !hasGroup;
        const localeChanged = displayedLocale !== getLocale();
        if (displayedEntry !== entry || localeChanged) {
            if (displayedEntry !== entry) resetView();
            else blocks.replaceChildren();
            const fragment = document.createDocumentFragment();
            for (const group of entry.data.groups) {
                if (fragment.childElementCount) {
                    const divider = document.createElement('md-divider');
                    divider.setAttribute('aria-hidden', 'true');
                    fragment.append(divider);
                }
                const item = document.createElement('md-list-item');
                item.type = 'button';
                item.dataset.block = String(group.id);
                const label = document.createElement('span');
                label.slot = 'headline';
                label.textContent = `${group.name} (${group.offsets.length.toLocaleString(getLocale())})`;
                item.append(label);
                item.addEventListener('click', () => {
                    entry.group = group;
                    entry.page = 0;
                    entry.selected = null;
                    selectCodepoint(null);
                    notice.textContent = '';
                    refresh();
                    // With document scrolling, a block near the end of the
                    // list may be far below the start of the glyph grid.
                    if (compactLayout.matches) blockPanel.open = false;
                    const title = byId('block-title');
                    const rect = title.getBoundingClientRect();
                    const headerBottom = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0;
                    if (compactLayout.matches || rect.top < headerBottom || rect.bottom > window.innerHeight) {
                        title.focus({ preventScroll: true });
                        title.scrollIntoView({ block: 'start' });
                    }
                });
                fragment.append(item);
            }
            blocks.append(fragment);
            displayedEntry = entry;
        }
        displayedLocale = getLocale();
        if (localeChanged) {
            notice.textContent = desired !== null && entry.selected === null ? t('map.notMapped', { codepoint: formatCodepoint(desired) }) : '';
        }
        const locating = appliedEntry !== entry;
        if (locating) {
            appliedEntry = entry;
            entry.selected = null;
            if (desired !== null) {
                const found = locateCodepoint(entry.data.pairs, entry.data.groups, desired);
                if (found) {
                    entry.group = found.group;
                    entry.page = found.page;
                    entry.selected = desired;
                    notice.textContent = '';
                } else notice.textContent = t('map.notMapped', { codepoint: formatCodepoint(desired) });
            }
        }
        if (!hasGroup) return;
        const group = entry.group;
        if (displayedGroup !== group || localeChanged) {
            for (const item of blocks.querySelectorAll('[data-block]')) {
                const selected = item.dataset.block === String(group.id);
                if (selected) item.setAttribute('aria-current', 'true');
                else item.removeAttribute('aria-current');
            }
        }
        const page = entry.page;
        const faceKey = face.status === 'ready' ? face.family : null;
        if (displayedGroup !== group || displayedPage !== page || displayedFace !== faceKey || localeChanged) {
            renderPage(entry, faceKey);
            displayedGroup = group;
            displayedPage = page;
            displayedFace = faceKey;
        }
        updateSelection(entry);
        if (locating && entry.selected !== null) grid.querySelector(`[data-cp="${entry.selected}"]`)?.scrollIntoView({ block: 'nearest' });
    }

    function renderPage(entry, family) {
        const group = entry.group;
        const start = entry.page * MAP_PAGE_SIZE;
        const end = Math.min(start + MAP_PAGE_SIZE, group.offsets.length);
        const range = BLOCKS[group.id];
        byId('block-title').textContent = range ? `${group.name} (${formatCodepoint(range[0])}–${formatCodepoint(range[1])})` : group.name;
        byId('page-label').textContent = t('map.range', { start: (start + 1).toLocaleString(getLocale()), end: end.toLocaleString(getLocale()), total: group.offsets.length.toLocaleString(getLocale()) });
        const pages = Math.ceil(group.offsets.length / MAP_PAGE_SIZE);
        byId('page-jump').hidden = pages <= 1;
        byId('page').max = String(pages);
        byId('page').value = String(entry.page + 1);
        previous.disabled = start === 0;
        next.disabled = end === group.offsets.length;
        const fragment = document.createDocumentFragment();
        for (let index = start; index < end; index++) {
            const offset = group.offsets[index];
            const cp = entry.data.pairs[offset], gid = entry.data.pairs[offset + 1];
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'map-glyph';
            button.dataset.cp = String(cp);
            button.setAttribute('aria-label', t('map.glyphAria', { codepoint: formatCodepoint(cp), gid }));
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
                selectCodepoint(cp);
                notice.textContent = '';
                updateSelection(entry);
            });
            fragment.append(button);
        }
        grid.replaceChildren(fragment);
    }

    function updateSelection(entry) {
        const cp = entry.selected;
        for (const button of grid.children) button.setAttribute('aria-pressed', String(Number(button.dataset.cp) === cp));
        const found = cp === null ? null : locateCodepoint(entry.data.pairs, entry.data.groups, cp);
        byId('selection').hidden = !found;
        if (!found) return;
        byId('selected-codepoint').textContent = `${formatCodepoint(cp)} · $${cp.toString(16).toUpperCase().padStart(4, '0')} · GID ${found.gid}`;
        preview.disabled = !SLOTS.every(key => fonts[key]?.status === 'ready');
        diff.disabled = preview.disabled || workerFailed;
    }

    function findCharacter() {
        const entry = entryFor(slot);
        if (entry?.data.status !== 'ready') return;
        const cp = parseCodepoint(search.value ?? '');
        if (cp === null) {
            notice.textContent = t('map.invalidCodepoint');
            return;
        }
        const found = locateCodepoint(entry.data.pairs, entry.data.groups, cp);
        if (!found) {
            entry.selected = null;
            selectCodepoint(cp);
            updateSelection(entry);
            notice.textContent = t('map.notMapped', { codepoint: formatCodepoint(cp) });
            return;
        }
        entry.group = found.group;
        entry.page = found.page;
        entry.selected = cp;
        selectCodepoint(cp);
        notice.textContent = '';
        refresh();
        grid.querySelector(`[data-cp="${cp}"]`)?.focus();
    }

    fontSelect.addEventListener('change', () => {
        if (!SLOTS.includes(fontSelect.value)) return;
        slot = fontSelect.value;
        appliedEntry = null;
        resetView();
        onLocation(location());
        refresh();
    });
    find.addEventListener('click', findCharacter);
    search.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); findCharacter(); }
    });
    for (const [button, delta] of [[previous, -1], [next, 1]]) {
        button.addEventListener('click', () => {
            const entry = entryFor(slot);
            if (!entry?.group || button.disabled) return;
            entry.page += delta;
            entry.selected = null;
            selectCodepoint(null);
            notice.textContent = '';
            refresh();
        });
    }
    function jumpPage() {
        const entry = entryFor(slot);
        if (!entry?.group) return;
        const page = Number(byId('page').value);
        const pages = Math.ceil(entry.group.offsets.length / MAP_PAGE_SIZE);
        if (!Number.isInteger(page) || page < 1 || page > pages) {
            notice.textContent = t('map.invalidPage', { pages });
            return;
        }
        entry.page = page - 1;
        entry.selected = null;
        selectCodepoint(null);
        notice.textContent = '';
        refresh();
    }
    byId('go').addEventListener('click', jumpPage);
    byId('page').addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); jumpPage(); }
    });
    preview.addEventListener('click', () => {
        const cp = entryFor(slot)?.selected;
        if (cp != null && !preview.disabled) onPreview(slot, cp);
    });
    diff.addEventListener('click', () => {
        const cp = entryFor(slot)?.selected;
        if (cp != null && !diff.disabled) onDiff(slot, cp);
    });
    initResizer(byId('browser'), byId('sidebar'), byId('resizer'));

    return {
        render(nextFonts, visible, ready, failed) {
            fonts = nextFonts;
            active = visible;
            workerReady = ready;
            workerFailed = failed;
            if (displayedEntry && !SLOTS.some(key => entryFor(key) === displayedEntry)) resetView();
            if (appliedEntry && !SLOTS.some(key => entryFor(key) === appliedEntry)) appliedEntry = null;
            refresh();
        },
        location,
        setLocation(route) {
            if ((route.slot ?? null) === slot && (route.cp ?? null) === desired) return;
            slot = route.slot ?? null;
            desired = route.cp ?? null;
            appliedEntry = null;
            resetView();
            search.value = desired === null ? '' : formatCodepoint(desired);
        },
        dispose() {
            compactLayout.removeEventListener('change', syncBlockPanel);
            active = false;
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
