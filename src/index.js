import '@material/web/button/filled-button.js';
import '@material/web/progress/linear-progress.js';
import './styles.css';
import DiffClient from './diff-client.js';
import { getState, subscribe, updateState } from './app-state.js';
import { initLoadTab, renderLoadTab } from './tabs/load.js';
import { initDiffTab, renderDiffTab } from './tabs/diff.js';

const client = new DiffClient();
const tabButtons = [...document.querySelectorAll('.tab-button')];
const tabPanels = [...document.querySelectorAll('.tab-content')];
const statusLabel = document.querySelector('#app-status span:last-child');
const globalError = document.getElementById('global-error');
const fileReadIds = { old: 0, new: 0 };
let comparisonRevision = 0;

initLoadTab(selectFont);
initDiffTab({
    onGenerate: generateDiff,
    onDownload: downloadHtml,
    onOpen: openReport,
});

for (const button of tabButtons) {
    button.addEventListener('click', () => switchTab(button.dataset.tab));
}

document.querySelector('[data-home]').addEventListener('click', event => {
    event.preventDefault();
    switchTab('load');
});

subscribe(render);
render();

client.ready.then(() => {
    updateState({ workerReady: true, error: null });
}).catch(error => {
    console.error(error);
    updateState({ workerReady: false, error: 'Initialization failed.' });
});

client.onFatal = error => {
    console.error(error);
    updateState({ workerReady: false, isRunning: false, error: 'Background processing is unavailable.' });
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
    updateState({ isRunning: false, report: null, progress: [], error: null });
}

async function generateDiff() {
    const { fonts, workerReady, isRunning } = getState();
    if (!workerReady || isRunning || !fonts.old?.bytes || !fonts.new?.bytes) return;

    const taskRevision = ++comparisonRevision;
    updateState({
        activeTab: 'diff',
        isRunning: true,
        report: null,
        progress: [],
        error: null,
    });

    try {
        const report = await client.compare(fonts.old.bytes, fonts.new.bytes, message => {
            if (taskRevision !== comparisonRevision) return;
            const progress = [...getState().progress, message];
            updateState({ progress });
        });
        if (taskRevision === comparisonRevision) updateState({ report });
    } catch (error) {
        if (taskRevision === comparisonRevision) {
            console.error(error);
            updateState({ error: 'Font comparison failed.' });
        }
    } finally {
        if (taskRevision === comparisonRevision) updateState({ isRunning: false });
    }
}

function downloadHtml() {
    const report = getState().report;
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
    const report = getState().report;
    if (!report) return;
    const url = URL.createObjectURL(new Blob([report], { type: 'text/html' }));
    const tab = window.open(url, '_blank');
    if (!tab) updateState({ error: 'The report could not be opened. Check your browser popup settings.' });
    else tab.opener = null;
    window.setTimeout(() => URL.revokeObjectURL(url), tab ? 60_000 : 0);
}

function switchTab(tabName) {
    const button = tabButtons.find(item => item.dataset.tab === tabName);
    if (!button || button.disabled) return;
    updateState({ activeTab: tabName });
}

function render() {
    const state = getState();
    const fontsReady = state.fonts.old?.status === 'ready' && state.fonts.new?.status === 'ready';

    for (const button of tabButtons) {
        const tabName = button.dataset.tab;
        const active = state.activeTab === tabName;
        button.disabled = !['load', 'info'].includes(tabName) && !fontsReady;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', String(active));
    }

    for (const panel of tabPanels) {
        const active = panel.id === `tab-${state.activeTab}`;
        panel.classList.toggle('is-active', active);
        panel.hidden = !active;
    }

    if (!fontsReady && !['load', 'info'].includes(state.activeTab)) {
        updateState({ activeTab: 'load' });
        return;
    }

    renderLoadTab(state.fonts);
    renderDiffTab({
        canCompare: state.workerReady && fontsReady,
        isRunning: state.isRunning,
        hasReport: Boolean(state.report),
        progress: state.progress,
    });

    statusLabel.textContent = !state.workerReady
        ? 'Initializing'
        : fontsReady
            ? 'Two fonts loaded'
            : 'Ready';
    globalError.textContent = state.error || '';
    globalError.hidden = !state.error;
}

window.addEventListener('beforeunload', () => client.terminate());
