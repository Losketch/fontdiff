import { getLocale, t } from '../../preferences/i18n.js';

const SLOTS = ['old', 'new'];
const slotKey = slot => slot === 'old' ? 'Original' : 'New';

export function initLoadTab(onFileSelected, onClear) {
    for (const slot of SLOTS) {
        const zone = document.querySelector(`[data-drop-zone="${slot}"]`);
        const input = zone.querySelector('input[type="file"]');
        const browseButton = zone.querySelector('[data-action="browse"]');
        const clearButton = zone.querySelector('[data-action="clear"]');

        const selectFile = file => {
            if (file) onFileSelected(slot, file);
        };

        browseButton.addEventListener('click', event => {
            event.stopPropagation();
            input.click();
        });
        clearButton.addEventListener('click', event => {
            event.stopPropagation();
            onClear(slot);
        });
        zone.addEventListener('click', event => {
            if (zone.dataset.hasFile === 'true') return;
            if (event.target.closest('md-outlined-button, md-text-button, input, button, a')) return;
            input.click();
        });
        zone.addEventListener('keydown', event => {
            if (zone.dataset.hasFile === 'true' || event.target !== zone) return;
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                input.click();
            }
        });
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
        const clear = zone.querySelector('[data-action="clear"]');
        const slotName = slotKey(slot);
        const chooseLabel = t(`font.choose${slotName}`);
        const replaceLabel = t(`font.replace${slotName}`);

        zone.dataset.hasFile = String(Boolean(file));
        zone.classList.toggle('is-empty', !file);
        zone.setAttribute('role', file ? 'group' : 'button');
        zone.tabIndex = file ? -1 : 0;
        zone.setAttribute('aria-label', file ? t(`font.${slot === 'old' ? 'original' : 'new'}.title`) : chooseLabel);
        error.textContent = errors[slot] || '';
        error.hidden = !errors[slot];
        clear.hidden = !file;
        clear.textContent = t('common.remove');
        clear.setAttribute('aria-label', t(`font.remove${slotName}`));
        name.textContent = file?.name || t('font.noFile');
        details.textContent = !file ? '' : font.status === 'reading'
            ? t('font.reading')
            : `${formatFileSize(file.size)} · ${t(font.status === 'ready' ? 'font.ready' : 'font.unavailable')}`;
        browseButton.textContent = file ? t('font.replace') : t('font.choose');
        browseButton.setAttribute('aria-label', file ? replaceLabel : chooseLabel);
        zone.querySelector('input[type="file"]').setAttribute('aria-label', file ? replaceLabel : chooseLabel);
    }
}

function formatFileSize(bytes) {
    const locale = getLocale();
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} KB`;
    return `${(bytes / (1024 * 1024)).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
}
