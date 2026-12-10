const SIDEBAR_STORAGE_KEY = 'fontdiff-sidebar-collapsed';

export function parseSidebarPreference(value) {
    return value === 'true';
}

export function initShell(onNavigate) {
    const shell = document.getElementById('app-shell');
    const nav = document.getElementById('tab-bar');
    const sidebarToggle = document.getElementById('sidebar-toggle');
    const mobileToggle = document.getElementById('mobile-nav-toggle');
    const backdrop = document.getElementById('sidebar-backdrop');
    const workspaceTitle = document.getElementById('workspace-title');
    const buttons = [...nav.querySelectorAll('[data-tab]')];
    let mobileOpen = false;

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
        const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
        sidebarToggle.setAttribute('aria-label', label);
        sidebarToggle.title = label;
        try {
            localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
        } catch {
            // The layout remains usable without persisted preferences.
        }
    }

    function closeMobileNavigation(restoreFocus = false) {
        if (!mobileOpen) return;
        mobileOpen = false;
        shell.classList.remove('mobile-nav-open');
        backdrop.hidden = true;
        mobileToggle.setAttribute('aria-expanded', 'false');
        mobileToggle.setAttribute('aria-label', 'Open navigation');
        if (restoreFocus) mobileToggle.focus();
    }

    function openMobileNavigation() {
        mobileOpen = true;
        shell.classList.add('mobile-nav-open');
        backdrop.hidden = false;
        mobileToggle.setAttribute('aria-expanded', 'true');
        mobileToggle.setAttribute('aria-label', 'Close navigation');
        buttons.find(button => button.getAttribute('aria-selected') === 'true')?.focus();
    }

    function handleNavigation(event) {
        const button = event.target.closest('[data-tab]');
        if (!button || !nav.contains(button)) return;
        const tab = button.dataset.tab;
        if (tab) onNavigate(tab);
        closeMobileNavigation();
    }

    function handleKeyboard(event) {
        const current = event.target.closest?.('[data-tab]');
        if (!current || !nav.contains(current)) return;
        const index = buttons.indexOf(current);
        let nextIndex = index;
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextIndex = (index + 1) % buttons.length;
        else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextIndex = (index - 1 + buttons.length) % buttons.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = buttons.length - 1;
        else if (event.key === 'Escape') {
            closeMobileNavigation(true);
            return;
        } else return;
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
        }
        const label = active?.querySelector('.nav-label')?.textContent?.trim() || 'FontDiff';
        workspaceTitle.textContent = label;
        document.title = `${label} · FontDiff`;
    }

    const handleSidebarToggle = () => setCollapsed(!collapsed);
    const handleMobileToggle = () => mobileOpen ? closeMobileNavigation() : openMobileNavigation();
    const handleBackdropClick = () => closeMobileNavigation();
    const handleWindowKeydown = event => {
        if (event.key === 'Escape') closeMobileNavigation(true);
    };
    const handleResize = () => {
        if (window.innerWidth > 760) closeMobileNavigation();
    };

    setCollapsed(collapsed);
    sidebarToggle.addEventListener('click', handleSidebarToggle);
    mobileToggle.addEventListener('click', handleMobileToggle);
    backdrop.addEventListener('click', handleBackdropClick);
    nav.addEventListener('click', handleNavigation);
    nav.addEventListener('keydown', handleKeyboard);
    window.addEventListener('keydown', handleWindowKeydown);
    window.addEventListener('resize', handleResize);

    return {
        setActiveTab,
        dispose() {
            sidebarToggle.removeEventListener('click', handleSidebarToggle);
            mobileToggle.removeEventListener('click', handleMobileToggle);
            backdrop.removeEventListener('click', handleBackdropClick);
            nav.removeEventListener('click', handleNavigation);
            nav.removeEventListener('keydown', handleKeyboard);
            window.removeEventListener('keydown', handleWindowKeydown);
            window.removeEventListener('resize', handleResize);
            closeMobileNavigation();
        },
    };
}
