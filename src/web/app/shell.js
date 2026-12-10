import { t } from '../preferences/i18n.js';

const SIDEBAR_STORAGE_KEY = 'fontdiff-sidebar-collapsed';

export function parseSidebarPreference(value) {
    return value === 'true';
}

export function initShell(onNavigate) {
    const shell = document.getElementById('app-shell');
    const nav = document.getElementById('tab-bar');
    const sidebarToggle = document.getElementById('sidebar-toggle');
    const workspaceTitle = document.getElementById('workspace-title');
    const buttons = [...nav.querySelectorAll('[data-tab]')];

    let collapsed = false;
    try {
        collapsed = parseSidebarPreference(localStorage.getItem(SIDEBAR_STORAGE_KEY));
    } catch {
        // Storage can be unavailable in private or restricted browser contexts.
    }

    function setCollapsed(value) {
        collapsed = Boolean(value);
        shell.classList.toggle('sidebar-collapsed', collapsed);
        sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
        const label = t(collapsed ? 'nav.sidebar.expand' : 'nav.sidebar.collapse');
        sidebarToggle.setAttribute('aria-label', label);
        sidebarToggle.title = label;
        try {
            localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
        } catch {
            // The layout remains usable without persisted preferences.
        }
    }

    function updateOrientation() {
        nav.setAttribute('aria-orientation', window.innerWidth <= 760 ? 'horizontal' : 'vertical');
    }

    function handleNavigation(event) {
        const button = event.target.closest('[data-tab]');
        if (!button || !nav.contains(button)) return;
        if (button.dataset.tab) onNavigate(button.dataset.tab);
    }

    function handleKeyboard(event) {
        const current = event.target.closest?.('[data-tab]');
        if (!current || !nav.contains(current)) return;
        const index = buttons.indexOf(current);
        const mobile = window.innerWidth <= 760;
        let nextIndex = index;
        if (event.key === (mobile ? 'ArrowRight' : 'ArrowDown')) nextIndex = (index + 1) % buttons.length;
        else if (event.key === (mobile ? 'ArrowLeft' : 'ArrowUp')) nextIndex = (index - 1 + buttons.length) % buttons.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = buttons.length - 1;
        else return;
        event.preventDefault();
        const next = buttons[nextIndex];
        next.focus();
        onNavigate(next.dataset.tab);
    }

    function setActiveTab(tab) {
        const active = buttons.find(button => button.dataset.tab === tab);
        for (const button of buttons) {
            const selected = button === active;
            button.classList.toggle('is-active', selected);
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
            const label = t(`nav.${button.dataset.tab}`);
            button.setAttribute('aria-label', label);
            button.title = label;
        }
        const label = active ? t(`nav.${active.dataset.tab}`) : 'FontDiff';
        workspaceTitle.textContent = label;
        document.title = `${label} · FontDiff`;
    }

    const handleSidebarToggle = () => setCollapsed(!collapsed);
    setCollapsed(collapsed);
    updateOrientation();
    sidebarToggle.addEventListener('click', handleSidebarToggle);
    window.addEventListener('resize', updateOrientation);
    nav.addEventListener('click', handleNavigation);
    nav.addEventListener('keydown', handleKeyboard);

    return {
        setActiveTab,
        dispose() {
            sidebarToggle.removeEventListener('click', handleSidebarToggle);
            window.removeEventListener('resize', updateOrientation);
            nav.removeEventListener('click', handleNavigation);
            nav.removeEventListener('keydown', handleKeyboard);
        },
    };
}
