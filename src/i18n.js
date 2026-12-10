import en from './locales/en.js';
import zhCN from './locales/zh-CN.js';

const STORAGE_KEY = 'fontdiff-language';
const MODES = ['system', 'en', 'zh-CN'];
const LOCALES = { en, 'zh-CN': zhCN };
const listeners = new Set();
let languageMode = 'system';
let locale = 'en';

export function normalizeLanguageMode(value) {
    return MODES.includes(value) ? value : 'system';
}

export function resolveLocale(mode, preferredLanguage = globalThis.navigator?.language ?? 'en') {
    if (mode === 'zh-CN' || mode === 'en') return mode;
    return /^zh(?:-|$)/i.test(preferredLanguage) ? 'zh-CN' : 'en';
}

export function getLocale() {
    return locale;
}

export function getLanguageMode() {
    return languageMode;
}

export function t(key, values = {}) {
    const template = LOCALES[locale]?.[key] ?? LOCALES.en[key] ?? key;
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name) => String(values[name] ?? `{${name}}`));
}

export function applyTranslations(root = document) {
    const elements = root.querySelectorAll('[data-i18n], [data-i18n-aria-label], [data-i18n-title], [data-i18n-placeholder], [data-i18n-label], [data-i18n-alt]');
    for (const element of elements) {
        const textKey = element.getAttribute('data-i18n');
        if (textKey) element.textContent = t(textKey);
        for (const [attribute, dataAttribute] of [
            ['aria-label', 'data-i18n-aria-label'],
            ['title', 'data-i18n-title'],
            ['placeholder', 'data-i18n-placeholder'],
            ['label', 'data-i18n-label'],
            ['alt', 'data-i18n-alt'],
        ]) {
            const key = element.getAttribute(dataAttribute);
            if (key) element.setAttribute(attribute, t(key));
        }
    }
}

export function onLanguageChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function renderLanguageControl() {
    const button = document.getElementById('language-toggle');
    const menu = document.getElementById('language-menu');
    if (!button || !menu) return;
    button.textContent = locale === 'zh-CN' ? '中' : 'EN';
    button.setAttribute('aria-label', t('language.select'));
    button.title = t('language.select');
    for (const option of menu.querySelectorAll('[data-language-mode]')) {
        option.setAttribute('aria-checked', String(option.dataset.languageMode === languageMode));
    }
}

function updateLocale() {
    locale = resolveLocale(languageMode);
    document.documentElement.lang = locale;
    renderLanguageControl();
    applyTranslations();
    for (const listener of listeners) listener(locale);
}

export function setLanguageMode(value) {
    const next = normalizeLanguageMode(value);
    if (next === languageMode) return;
    languageMode = next;
    try {
        localStorage.setItem(STORAGE_KEY, languageMode);
    } catch {
        // Language selection remains active for this session.
    }
    updateLocale();
}

export function initI18n() {
    try {
        languageMode = normalizeLanguageMode(localStorage.getItem(STORAGE_KEY));
    } catch {
        languageMode = 'system';
    }

    const control = document.querySelector('.language-control');
    const button = document.getElementById('language-toggle');
    const menu = document.getElementById('language-menu');
    const options = menu ? [...menu.querySelectorAll('[data-language-mode]')] : [];
    let open = false;

    function closeMenu(restoreFocus = false) {
        if (!open || !menu) return;
        open = false;
        menu.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        if (restoreFocus) button.focus();
    }

    function openMenu() {
        if (!menu) return;
        open = true;
        menu.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        (options.find(option => option.dataset.languageMode === languageMode) ?? options[0])?.focus();
    }

    function handleButton() {
        if (open) closeMenu();
        else openMenu();
    }

    function handleMenuClick(event) {
        const option = event.target.closest('[data-language-mode]');
        if (!option || !menu.contains(option)) return;
        setLanguageMode(option.dataset.languageMode);
        closeMenu(true);
    }

    function handleMenuKeydown(event) {
        const current = event.target.closest?.('[data-language-mode]');
        if (!current) return;
        const index = options.indexOf(current);
        let next = index;
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % options.length;
        else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index - 1 + options.length) % options.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = options.length - 1;
        else if (event.key === 'Escape') { closeMenu(true); return; }
        else return;
        event.preventDefault();
        options[next].focus();
    }

    function handleOutsidePointer(event) {
        if (control && !control.contains(event.target)) closeMenu();
    }

    function handleWindowKeydown(event) {
        if (event.key === 'Escape') closeMenu(true);
    }

    function handleSystemLanguageChange() {
        if (languageMode === 'system') updateLocale();
    }

    button?.addEventListener('click', handleButton);
    menu?.addEventListener('click', handleMenuClick);
    menu?.addEventListener('keydown', handleMenuKeydown);
    window.addEventListener('pointerdown', handleOutsidePointer);
    window.addEventListener('keydown', handleWindowKeydown);
    window.addEventListener('languagechange', handleSystemLanguageChange);
    updateLocale();

    return () => {
        button?.removeEventListener('click', handleButton);
        menu?.removeEventListener('click', handleMenuClick);
        menu?.removeEventListener('keydown', handleMenuKeydown);
        window.removeEventListener('pointerdown', handleOutsidePointer);
        window.removeEventListener('keydown', handleWindowKeydown);
        window.removeEventListener('languagechange', handleSystemLanguageChange);
        closeMenu();
    };
}
