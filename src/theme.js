import { onLanguageChange, t } from './i18n.js';

const THEME_STORAGE_KEY = 'fontdiff-theme-mode';
const MODES = ['system', 'light', 'dark'];
const ICONS = {
    system: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg>',
    light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>',
    dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.2A8.5 8.5 0 0 1 8.8 3.8 8.8 8.8 0 1 0 20.2 15.2Z"/></svg>',
};

export function normalizeThemeMode(value) {
    return MODES.includes(value) ? value : 'system';
}

export function initTheme() {
    const root = document.documentElement;
    const control = document.querySelector('.theme-control');
    const button = document.getElementById('theme-toggle');
    const menu = document.getElementById('theme-menu');
    const options = [...menu.querySelectorAll('[data-theme-mode]')];
    let mode = 'system';
    try {
        mode = normalizeThemeMode(localStorage.getItem(THEME_STORAGE_KEY));
    } catch {
        // System appearance remains the default when storage is unavailable.
    }

    function render() {
        root.dataset.theme = mode;
        button.innerHTML = ICONS[mode];
        const modeLabel = t(`theme.${mode}`);
        button.setAttribute('aria-label', `${t('theme.select')}. ${t('theme.current', { mode: modeLabel })}`);
        button.title = t('theme.current', { mode: modeLabel });
        for (const option of options) {
            option.setAttribute('aria-checked', String(option.dataset.themeMode === mode));
        }
    }

    function closeMenu(restoreFocus = false) {
        if (menu.hidden) return;
        menu.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        if (restoreFocus) button.focus();
    }

    function openMenu() {
        menu.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        (options.find(option => option.dataset.themeMode === mode) ?? options[0])?.focus();
    }

    function handleButtonClick() {
        if (menu.hidden) openMenu();
        else closeMenu();
    }

    function handleMenuClick(event) {
        const option = event.target.closest('[data-theme-mode]');
        if (!option || !menu.contains(option)) return;
        mode = normalizeThemeMode(option.dataset.themeMode);
        render();
        try {
            localStorage.setItem(THEME_STORAGE_KEY, mode);
        } catch {
            // Theme changes still apply for the current session.
        }
        closeMenu(true);
    }

    function handleMenuKeydown(event) {
        const current = event.target.closest?.('[data-theme-mode]');
        if (!current) return;
        const index = options.indexOf(current);
        let nextIndex = index;
        if (event.key === 'ArrowDown') nextIndex = (index + 1) % options.length;
        else if (event.key === 'ArrowUp') nextIndex = (index - 1 + options.length) % options.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = options.length - 1;
        else if (event.key === 'Escape') {
            closeMenu(true);
            return;
        } else return;
        event.preventDefault();
        options[nextIndex].focus();
    }

    function handleOutsidePointer(event) {
        if (!control.contains(event.target)) closeMenu();
    }

    function handleWindowKeydown(event) {
        if (event.key === 'Escape') closeMenu(true);
    }

    button.addEventListener('click', handleButtonClick);
    menu.addEventListener('click', handleMenuClick);
    menu.addEventListener('keydown', handleMenuKeydown);
    window.addEventListener('pointerdown', handleOutsidePointer);
    window.addEventListener('keydown', handleWindowKeydown);
    render();
    const unsubscribeLanguage = onLanguageChange(render);

    return () => {
        button.removeEventListener('click', handleButtonClick);
        menu.removeEventListener('click', handleMenuClick);
        menu.removeEventListener('keydown', handleMenuKeydown);
        window.removeEventListener('pointerdown', handleOutsidePointer);
        window.removeEventListener('keydown', handleWindowKeydown);
        unsubscribeLanguage();
        closeMenu();
    };
}
