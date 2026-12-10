import '@material/web/button/filled-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/button/text-button.js';
import '@material/web/textfield/outlined-text-field.js';
import '@material/web/slider/slider.js';
import '@material/web/select/outlined-select.js';
import '@material/web/select/select-option.js';
import '@material/web/progress/linear-progress.js';
import './preferences/theme.css';
import './styles.css';
import './pages/load/styles.css';
import './pages/diff/styles.css';
import './pages/visual/styles.css';
import './pages/map/styles.css';
import './pages/info/styles.css';
import DiffClient from './fonts/diff-client.js';
import { getState, subscribe, updateState } from './app/app-state.js';
import { initLoadTab, renderLoadTab } from './pages/load/index.js';
import { initDiffTab, renderDiffTab } from './pages/diff/index.js';
import { initVisualTab } from './pages/visual/index.js';
import { initMapTab } from './pages/map/index.js';
import { createFontFaces } from './fonts/font-faces.js';
import { createFontMaps } from './fonts/font-maps.js';
import { formatRoute, normalizeRoute, parseRoute } from './app/navigation.js';
import { lookupGid } from './fonts/map-data.js';
import { initShell } from './app/shell.js';
import { initTheme } from './preferences/theme.js';
import { initI18n, onLanguageChange, t } from './preferences/i18n.js';

const disposeI18n = initI18n();
const client = new DiffClient();
const tabPanels = [...document.querySelectorAll('[role="tabpanel"]')];
const statusLabel = document.getElementById('app-status');
const globalError = document.getElementById('global-error');
const fileReadIds = { old: 0, new: 0 };
let comparisonRevision = 0;

const faces = createFontFaces(render);
const maps = createFontMaps(client, render);
let route = parseRoute(window.location.hash);

function writeLocation(next, replace = false) {
    route = normalizeRoute(next);
    const hash = formatRoute(route);
    if (window.location.hash !== hash) {
        if (replace) history.replaceState(null, '', hash);
        else history.pushState(null, '', hash);
    }
}

function navigate(next, fromHistory = false) {
    if (fromHistory) route = normalizeRoute(next);
    else writeLocation(next);
    if (route.tab === 'map') map.setLocation(route);
    if (route.tab === 'visual') visual.setLocation(route);
    updateState({ activeTab: route.tab });
}

function viewLocation(next) {
    // An input or selection changes the current address without flooding Back
    // history; explicit cross-workspace actions create navigation entries.
    if (next.tab === getState().activeTab) writeLocation(next, true);
}

function previewCodepoint(slot, cp) { navigate({ tab: 'visual', slot, cp }); }
function mapCodepoint(slot, cp) { navigate({ tab: 'map', slot, cp }); }
function diffCodepoint(slot, cp) {
    navigate({ tab: 'diff', slot, cp });
    if (!getState().comparison) generateDiff();
}

const visual = initVisualTab({ faces, onMap: mapCodepoint, onDiff: diffCodepoint, onLocation: viewLocation });
const map = initMapTab({ maps, faces, onPreview: previewCodepoint, onDiff: diffCodepoint, onLocation: viewLocation });
initLoadTab(selectFont, clearFont);
initDiffTab({
    onGenerate: generateDiff,
    onDownload: downloadHtml,
    onOpen: openReport,
    onPreview: previewCodepoint,
    onMap: mapCodepoint,
});

const shell = initShell(tab => {
    if (!tab || tab === getState().activeTab) return;
    navigate(tab === 'map' ? map.location() : tab === 'visual' ? visual.location() : { tab });
});
const disposeTheme = initTheme();
const unsubscribeLanguage = onLanguageChange(render);

function restoreLocation() {
    const next = parseRoute(window.location.hash);
    if (formatRoute(next) !== formatRoute(route)) navigate(next, true);
}
window.addEventListener('popstate', restoreLocation);
window.addEventListener('hashchange', restoreLocation);
const unsubscribe = subscribe(render);
navigate(route, true);

client.ready.then(() => {
    if (!client.closed) updateState({ workerReady: true });
}).catch(error => {
    console.error(error);
    updateState({ workerReady: false, workerFailed: true, workerError: t('errors.initialization') });
});

client.onFatal = error => {
    console.error(error);
    comparisonRevision++;
    updateState({ workerReady: false, workerFailed: true, workerError: t('errors.background') });
};

function setFontError(slot, error) {
    updateState({ fontErrors: { ...getState().fontErrors, [slot]: error } });
}

function replaceFont(slot, font) {
    comparisonRevision++;
    const state = getState();
    updateState({
        fonts: { ...state.fonts, [slot]: font },
        fontErrors: { ...state.fontErrors, [slot]: null },
        comparison: null,
        progress: [],
        error: null,
    });
}

function clearFont(slot) {
    fileReadIds[slot]++;
    replaceFont(slot, null);
}

async function selectFont(slot, file) {
    if (!file) return;
    if (!/\.(ttf|otf)$/i.test(file.name)) {
        setFontError(slot, t('font.error.type'));
        return;
    }

    const readId = ++fileReadIds[slot];
    replaceFont(slot, { file, bytes: null, status: 'reading' });
    try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (readId !== fileReadIds[slot]) return;
        const latestFonts = getState().fonts;
        updateState({ fonts: { ...latestFonts, [slot]: { file, bytes, status: 'ready' } } });
    } catch (error) {
        if (readId !== fileReadIds[slot]) return;
        console.error(error);
        const state = getState();
        updateState({
            fonts: { ...state.fonts, [slot]: null },
            fontErrors: { ...state.fontErrors, [slot]: t('font.error.read') },
        });
    }
}

async function generateDiff() {
    const { fonts, workerReady, isRunning } = getState();
    if (!workerReady || isRunning || !fonts.old?.bytes || !fonts.new?.bytes) return;

    const taskRevision = ++comparisonRevision;
    updateState({
        isRunning: true,
        comparison: null,
        progress: [],
        error: null,
    });

    try {
        const comparison = await client.compare(fonts.old.bytes, fonts.new.bytes, message => {
            if (taskRevision !== comparisonRevision) return;
            const progress = [...getState().progress, message];
            updateState({ progress });
        });
        if (taskRevision === comparisonRevision) updateState({ comparison });
    } catch (error) {
        if (taskRevision === comparisonRevision) {
            console.error(error);
            updateState({ error: t('errors.comparison') });
        }
    } finally {
        updateState({ isRunning: false });
    }
}

function downloadHtml() {
    const report = getState().comparison?.report;
    if (!report) return;
    const url = URL.createObjectURL(new Blob([report], { type: 'text/html' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'font-diff.html';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function openReport() {
    const report = getState().comparison?.report;
    if (!report) return;
    const url = URL.createObjectURL(new Blob([report], { type: 'text/html' }));
    const tab = window.open(url, '_blank');
    if (!tab) updateState({ error: t('errors.reportPopup') });
    else tab.opener = null;
    window.setTimeout(() => URL.revokeObjectURL(url), tab ? 60_000 : 0);
}

function diffTarget(state) {
    if (state.activeTab !== 'diff' || route.cp === undefined) return null;
    const { slot, cp } = route;
    const entry = maps.get(slot);
    if (state.comparison && state.workerReady && !state.isRunning) maps.ensure(slot);
    let status = entry?.status ?? 'idle';
    if (!state.comparison) {
        if (state.workerFailed) status = 'failed';
        else if (state.isRunning) status = 'comparing';
        else if (!state.fonts.old?.bytes || !state.fonts.new?.bytes) status = 'missing-fonts';
        else status = 'idle';
    } else if (state.workerFailed && status !== 'ready') status = 'failed';
    return { slot, cp, status, gid: status === 'ready' ? lookupGid(entry.pairs, cp) : null };
}

function render() {
    const state = getState();
    const fontsReady = state.fonts.old?.status === 'ready' && state.fonts.new?.status === 'ready';

    shell.setActiveTab(state.activeTab);

    for (const panel of tabPanels) {
        panel.hidden = panel.id !== `tab-${state.activeTab}`;
    }

    faces.sync(state.fonts);
    maps.sync(state.fonts);
    renderLoadTab(state.fonts, state.fontErrors);
    renderDiffTab({
        canCompare: state.workerReady && fontsReady,
        fontsReady,
        isRunning: state.isRunning,
        comparison: state.comparison,
        progress: state.progress,
        target: diffTarget(state),
    });

    visual.render(state.fonts, state.activeTab === 'visual', state.workerReady);
    map.render(state.fonts, state.activeTab === 'map', state.workerReady, state.workerFailed);

    statusLabel.textContent = state.workerFailed ? t('app.status.unavailable') : state.workerReady ? '' : t('app.status.initializing');
    globalError.textContent = state.workerError || state.error || '';
    globalError.hidden = !globalError.textContent;
}

window.addEventListener('pagehide', event => {
    if (!event.persisted) {
        unsubscribe();
        unsubscribeLanguage();
        shell.dispose();
        disposeTheme();
        disposeI18n();
        client.onFatal = null;
        window.removeEventListener('popstate', restoreLocation);
        window.removeEventListener('hashchange', restoreLocation);
        map.dispose();
        maps.dispose();
        visual.dispose();
        faces.dispose();
        client.terminate();
    }
});
