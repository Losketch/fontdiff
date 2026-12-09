import '@material/web/tabs/tabs.js';
import '@material/web/tabs/primary-tab.js';
import '@material/web/button/filled-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/button/text-button.js';
import '@material/web/divider/divider.js';
import '@material/web/textfield/outlined-text-field.js';
import '@material/web/slider/slider.js';
import '@material/web/select/outlined-select.js';
import '@material/web/select/select-option.js';
import '@material/web/progress/linear-progress.js';
import './styles.css';
import DiffClient from './diff-client.js';
import { getState, subscribe, updateState } from './app-state.js';
import { initLoadTab, renderLoadTab } from './tabs/load.js';
import { initDiffTab, renderDiffTab } from './tabs/diff.js';
import { initVisualTab } from './tabs/visual.js';
import { initMapTab } from './tabs/map.js';
import { createFontFaces } from './font-faces.js';

const client = new DiffClient();
const tabs = document.getElementById('tab-bar');
const tabButtons = [...tabs.querySelectorAll('[data-tab]')];
const tabPanels = [...document.querySelectorAll('[role="tabpanel"]')];
const statusLabel = document.getElementById('app-status');
const globalError = document.getElementById('global-error');
const fileReadIds = { old: 0, new: 0 };
let comparisonRevision = 0;

const faces = createFontFaces(render);
const visual = initVisualTab(faces);
function previewCodepoint(codepoint) {
    visual.setText(String.fromCodePoint(codepoint));
    updateState({ activeTab: 'visual' });
}
const map = initMapTab({ client, faces, onPreview: previewCodepoint });
initLoadTab(selectFont);
initDiffTab({
    onGenerate: generateDiff,
    onDownload: downloadHtml,
    onOpen: openReport,
    onPreview: previewCodepoint,
});

tabs.addEventListener('change', () => {
    const tab = tabs.activeTab;
    if (tab && tab.dataset.tab !== getState().activeTab) {
        updateState({ activeTab: tab.dataset.tab });
    }
});

const unsubscribe = subscribe(render);
render();

client.ready.then(() => {
    updateState({ workerReady: true });
}).catch(error => {
    console.error(error);
    updateState({ workerReady: false, workerFailed: true, error: 'Initialization failed.' });
});

client.onFatal = error => {
    console.error(error);
    updateState({ workerReady: false, workerFailed: true, isRunning: false, error: 'Background processing is unavailable.' });
};

async function selectFont(slot, file) {
    if (!file) return;
    if (!/\.(ttf|otf)$/i.test(file.name)) {
        fileReadIds[slot]++;
        const fonts = { ...getState().fonts };
        if (fonts[slot]?.status === 'reading') fonts[slot] = null;
        updateState({ fonts, error: 'Choose a TTF or OTF font file.' });
        return;
    }

    const readId = ++fileReadIds[slot];
    invalidateComparison();
    const fonts = { ...getState().fonts, [slot]: { file, bytes: null, status: 'reading' } };
    updateState({ fonts, error: null });

    try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (readId !== fileReadIds[slot]) return;
        const latestFonts = getState().fonts;
        updateState({ fonts: { ...latestFonts, [slot]: { file, bytes, status: 'ready' } } });
    } catch (error) {
        if (readId !== fileReadIds[slot]) return;
        console.error(error);
        const latestFonts = getState().fonts;
        updateState({
            fonts: { ...latestFonts, [slot]: null },
            error: 'Unable to read the selected file.',
        });
    }
}

function invalidateComparison() {
    comparisonRevision++;
    updateState({ comparison: null, progress: [], error: null });
}

async function generateDiff() {
    const { fonts, workerReady, isRunning } = getState();
    if (!workerReady || isRunning || !fonts.old?.bytes || !fonts.new?.bytes) return;

    const taskRevision = ++comparisonRevision;
    updateState({
        activeTab: 'diff',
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
            updateState({ error: 'Font comparison failed.' });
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
    if (!tab) updateState({ error: 'The report could not be opened. Check your browser popup settings.' });
    else tab.opener = null;
    window.setTimeout(() => URL.revokeObjectURL(url), tab ? 60_000 : 0);
}

function render() {
    const state = getState();
    const fontsReady = state.fonts.old?.status === 'ready' && state.fonts.new?.status === 'ready';

    const activeIndex = tabButtons.findIndex(tab => tab.dataset.tab === state.activeTab);
    if (tabs.activeTabIndex !== activeIndex) tabs.activeTabIndex = activeIndex;

    for (const panel of tabPanels) {
        panel.hidden = panel.id !== `tab-${state.activeTab}`;
    }

    renderLoadTab(state.fonts);
    renderDiffTab({
        canCompare: state.workerReady && fontsReady,
        fontsReady,
        isRunning: state.isRunning,
        comparison: state.comparison,
        progress: state.progress,
    });

    faces.sync(state.fonts);
    visual.render(state.fonts, state.activeTab === 'visual');
    map.render(state.fonts, state.activeTab === 'map', state.workerReady, state.workerFailed);

    statusLabel.textContent = state.workerFailed ? 'Unavailable' : state.workerReady ? '' : 'Initializing';
    globalError.textContent = state.error || '';
    globalError.hidden = !state.error;
}

window.addEventListener('pagehide', event => {
    if (!event.persisted) {
        unsubscribe();
        client.onFatal = null;
        map.dispose();
        visual.dispose();
        faces.dispose();
        client.terminate();
    }
});
