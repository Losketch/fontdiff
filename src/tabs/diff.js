export function initDiffTab({ onGenerate, onDownload, onOpen }) {
    document.getElementById('generate-diff-btn').addEventListener('click', onGenerate);
    document.getElementById('download-btn').addEventListener('click', onDownload);
    document.getElementById('new-tab-btn').addEventListener('click', onOpen);
}

export function renderDiffTab({ canCompare, fontsReady, isRunning, hasReport, progress }) {
    const generateButton = document.getElementById('generate-diff-btn');
    const loading = document.getElementById('loading');
    const progressPanel = document.getElementById('progress');
    const resultActions = document.getElementById('result-actions');

    document.getElementById('diff-hint').textContent = !fontsReady
        ? 'Load two fonts to compare them.'
        : isRunning
            ? 'Comparing fonts…'
            : hasReport
                ? 'Report ready.'
                : canCompare ? '' : 'Comparison is unavailable.';
    generateButton.disabled = !canCompare || isRunning;
    loading.hidden = !isRunning;
    progressPanel.hidden = progress.length === 0 && !isRunning;
    progressPanel.textContent = progress.join('\n');
    progressPanel.scrollTop = progressPanel.scrollHeight;
    resultActions.hidden = !hasReport;
}
