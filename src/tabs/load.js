const SLOTS = ['old', 'new'];

export function initLoadTab(onFileSelected, onClear) {
    for (const slot of SLOTS) {
        const zone = document.querySelector(`[data-drop-zone="${slot}"]`);
        const input = zone.querySelector('input[type="file"]');
        const browseButton = zone.querySelector('[data-action="browse"]');

        const selectFile = file => {
            if (file) onFileSelected(slot, file);
        };

        browseButton.addEventListener('click', () => input.click());
        zone.querySelector('[data-action="clear"]').addEventListener('click', () => onClear(slot));
        input.addEventListener('change', () => {
            selectFile(input.files?.[0]);
            input.value = '';
        });
        zone.addEventListener('dragover', event => {
            event.preventDefault();
            zone.classList.add('is-dragging');
        });
        zone.addEventListener('dragleave', event => {
            if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-dragging');
        });
        zone.addEventListener('drop', event => {
            event.preventDefault();
            zone.classList.remove('is-dragging');
            selectFile(event.dataTransfer?.files?.[0]);
        });
    }
}

export function renderLoadTab(fonts, errors) {
    for (const slot of SLOTS) {
        const zone = document.querySelector(`[data-drop-zone="${slot}"]`);
        const font = fonts[slot];
        const file = font?.file;
        const name = zone.querySelector('[data-role="file-name"]');
        const details = zone.querySelector('[data-role="file-details"]');
        const browseButton = zone.querySelector('[data-action="browse"]');

        const error = zone.querySelector('[data-role="file-error"]');
        error.textContent = errors[slot] || '';
        error.hidden = !errors[slot];
        const clear = zone.querySelector('[data-action="clear"]');
        clear.hidden = !file;
        clear.setAttribute('aria-label', `Remove Font ${slot === 'old' ? 'A' : 'B'}`);
        name.textContent = file?.name || 'No file selected';
        details.textContent = !file
            ? ''
            : font.status === 'reading'
                ? 'Reading file…'
                : `${formatFileSize(file.size)} · ${font.status === 'ready' ? 'Ready' : 'Unavailable'}`;
        browseButton.textContent = file ? 'Replace font' : 'Choose font';
        browseButton.setAttribute('aria-label', `${file ? 'Replace' : 'Choose'} Font ${slot === 'old' ? 'A' : 'B'}`);
    }
}

function formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
