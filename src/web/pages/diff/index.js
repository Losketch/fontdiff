import { CATEGORIES, locateDifference } from './location.js';
import { formatCodepoint } from '../../fonts/map-data.js';
import { getLocale, t } from '../../preferences/i18n.js';

const PAGE_SIZE = 100;
let displayedComparison;
let onPreview, onMap;
let categories = new Map(), lastLocation = null, renderedLocale = null;

export function initDiffTab({ onGenerate, onDownload, onOpen, onPreview: preview, onMap: map }) {
    onPreview = preview;
    onMap = map;
    document.getElementById('generate-diff-btn').addEventListener('click', onGenerate);
    document.getElementById('download-btn').addEventListener('click', onDownload);
    document.getElementById('new-tab-btn').addEventListener('click', onOpen);
}

export function renderDiffTab({ canCompare, fontsReady, isRunning, comparison, progress, target }) {
    const loading = document.getElementById('loading');
    const progressPanel = document.getElementById('progress');
    document.getElementById('diff-hint').textContent = !fontsReady
        ? t('diff.loadTwo')
        : isRunning
            ? t('diff.comparing')
            : comparison
                ? t('diff.complete')
                : canCompare ? '' : t('diff.unavailable');
    document.getElementById('generate-diff-btn').disabled = !canCompare || isRunning;
    loading.hidden = !isRunning;
    progressPanel.hidden = !isRunning;
    progressPanel.textContent = isRunning ? progress.join('\n') : '';
    progressPanel.scrollTop = progressPanel.scrollHeight;
    document.getElementById('result-actions').hidden = !comparison;

    const locale = getLocale();
    if (displayedComparison === comparison && renderedLocale === locale) {
        renderLocation(comparison, target);
        return;
    }
    renderedLocale = locale;
    lastLocation = null;
    categories = new Map();
    displayedComparison = comparison;
    const results = document.getElementById('diff-results');
    results.replaceChildren();
    results.hidden = !comparison;
    if (!comparison) {
        renderLocation(comparison, target);
        return;
    }

    const total = CATEGORIES.reduce((sum, [key]) => sum + comparison.changes[key].length, 0);
    const summary = document.createElement('p');
    summary.textContent = total ? t('diff.summary', { count: total.toLocaleString(locale) }) : t('diff.empty');
    summary.className = 'supporting-text';
    results.append(summary);
    let first = true;
    for (const [key, title] of CATEGORIES) {
        const rows = comparison.changes[key];
        const category = createCategory(t(`diff.category.${key}`), rows);
        const { section } = category;
        categories.set(key, category);
        if (first && rows.length) {
            section.open = true;
            first = false;
        }
        results.append(section);
    }
    renderLocation(comparison, target);
}

function renderLocation(comparison, target) {
    const label = document.getElementById('diff-location');
    const key = target ? JSON.stringify(target) : '';
    if (lastLocation === key) return;
    lastLocation = key;
    for (const category of categories.values()) category.clearHighlight();
    label.hidden = !target;
    if (!target) return;
    const fontName = t(target.slot === 'old' ? 'font.original.title' : 'font.new.title');
    const name = `${formatCodepoint(target.cp)} · ${fontName}`;
    if (!comparison) {
        const message = target.status === 'comparing' ? t('diff.locating.comparing')
            : target.status === 'failed' ? t('diff.locating.failed')
            : target.status === 'missing-fonts' ? t('diff.locating.missing')
            : t('diff.locating.idle');
        label.textContent = `${name}: ${message}`;
        return;
    }
    if (target.status !== 'ready') {
        label.textContent = `${name}: ${target.status === 'failed' ? t('diff.locating.mappingFailed') : t('diff.locating.mapping')}`;
        return;
    }
    if (target.gid === null) {
        label.textContent = `${name}: ${t('diff.locating.notMapped')}`;
        return;
    }
    const found = locateDifference(comparison, target.slot, target.gid);
    label.textContent = `${name} · GID ${target.gid}: ${found ? t('diff.locating.found') : t('diff.locating.notFound')}`;
    if (found) categories.get(found.key).openAt(found.index);
}

function createCategory(title, rows) {
    const section = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = `${title} (${rows.length.toLocaleString(getLocale())})`;
    const content = document.createElement('div');
    content.className = 'diff-category-content';
    section.append(summary, content);
    let page = 0, highlighted = -1, renderedPage = -1;
    function renderPage() {
        content.replaceChildren();
        renderedPage = page;
        if (!rows.length) {
            content.textContent = t('diff.noCategory');
            return;
        }
        const table = document.createElement('table');
        table.className = 'diff-table';
        const head = table.createTHead().insertRow();
        for (const label of [t('diff.table.original'), t('diff.table.new'), t('diff.table.actions')]) {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            head.append(cell);
        }
        const body = table.createTBody();
        const start = page * PAGE_SIZE;
        const end = Math.min(start + PAGE_SIZE, rows.length);
        for (let index = start; index < end; index++) {
            const change = rows[index];
            const tr = body.insertRow();
            tr.dataset.index = String(index);
            if (index === highlighted) tr.classList.add('diff-located');
            renderGlyph(tr.insertCell(), change.old, 'old');
            renderGlyph(tr.insertCell(), change.new, 'new');
            const action = tr.insertCell();
            const codepoint = previewCodepoint(change);
            if (codepoint !== null) {
                const button = document.createElement('md-text-button');
                button.textContent = t('diff.visual');
                button.setAttribute('aria-label', t('diff.compareAria', { codepoint: formatCodepoint(codepoint) }));
                button.addEventListener('click', () => onPreview(change.old ? 'old' : 'new', codepoint));
                action.append(button);
            }
        }
        const scroll = document.createElement('div');
        scroll.className = 'diff-table-scroll';
        scroll.append(table);
        content.append(scroll);
        if (rows.length <= PAGE_SIZE) return;
        const pager = document.createElement('div');
        pager.className = 'toolbar diff-pager';
        const label = document.createElement('span');
        label.className = 'supporting-text';
        label.textContent = t('diff.pageRange', { start: (start + 1).toLocaleString(getLocale()), end: end.toLocaleString(getLocale()), total: rows.length.toLocaleString(getLocale()) });
        label.setAttribute('role', 'status');
        const previous = pageButton(t('diff.previous'), page === 0, -1);
        const next = pageButton(t('diff.next'), end === rows.length, 1);
        pager.append(previous, label, next);
        content.append(pager);
    }
    function pageButton(label, disabled, offset) {
        const button = document.createElement('md-text-button');
        button.textContent = label;
        button.disabled = disabled;
        button.addEventListener('click', () => {
            if (button.disabled) return;
            page += offset;
            renderPage();
            // Restore focus after replacing the pagination controls.
            const controls = content.querySelectorAll('.diff-pager md-text-button');
            const preferred = controls[offset > 0 ? 1 : 0];
            (preferred.disabled ? controls[offset > 0 ? 0 : 1] : preferred).focus();
        });
        return button;
    }
    section.addEventListener('toggle', () => {
        if (section.open) {
            if (renderedPage !== page) renderPage();
        } else {
            content.replaceChildren();
            renderedPage = -1;
        }
    });
    return {
        section,
        clearHighlight() {
            highlighted = -1;
            content.querySelector('.diff-located')?.classList.remove('diff-located');
        },
        openAt(index) {
            highlighted = index;
            page = Math.floor(index / PAGE_SIZE);
            section.open = true;
            renderPage();
            content.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
        },
    };
}

function renderGlyph(cell, glyph, slot) {
    if (!glyph) {
        cell.textContent = '—';
        return;
    }
    const name = document.createElement('div');
    name.textContent = glyph.name;
    const meta = document.createElement('div');
    meta.className = 'supporting-text';
    meta.textContent = `GID ${glyph.gid} · ${glyph.codepoint === null ? t('diff.noUnicode') : formatCodepoint(glyph.codepoint)}`;
    cell.append(name, meta);
    if (glyph.codepoint !== null) {
        const button = document.createElement('md-text-button');
        button.textContent = t('diff.map');
        button.setAttribute('aria-label', t('diff.locateAria', { codepoint: formatCodepoint(glyph.codepoint), font: t(slot === 'old' ? 'font.original.title' : 'font.new.title') }));
        button.addEventListener('click', () => onMap(slot, glyph.codepoint));
        cell.append(button);
    }
}

function previewCodepoint({ old, new: target }) {
    // A shared character can be shaped in both fonts. If a paired glyph maps
    // to different codepoints, comparing one of them would show a different glyph.
    if (old && target) return old.codepoint === target.codepoint ? old.codepoint : null;
    return (old ?? target)?.codepoint ?? null;
}
