import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeThemeMode, initTheme } from '../src/theme.js';
import { parseSidebarPreference, initShell } from '../src/shell.js';

class FakeClassList {
    values = new Set();
    add(value) { this.values.add(value); }
    remove(value) { this.values.delete(value); }
    contains(value) { return this.values.has(value); }
    toggle(value, force) {
        const shouldAdd = force === undefined ? !this.values.has(value) : Boolean(force);
        if (shouldAdd) this.add(value); else this.remove(value);
        return shouldAdd;
    }
}

class FakeElement {
    constructor({ tab, label, themeMode } = {}) {
        this.dataset = {};
        if (tab) this.dataset.tab = tab;
        if (themeMode) this.dataset.themeMode = themeMode;
        this.label = label ? { textContent: label } : null;
        this.attrs = {};
        this.listeners = new Map();
        this.classList = new FakeClassList();
        this.children = [];
        this.hidden = true;
        this.textContent = '';
        this.title = '';
        this.tabIndex = -1;
    }
    addEventListener(type, callback) {
        const list = this.listeners.get(type) ?? [];
        list.push(callback);
        this.listeners.set(type, list);
    }
    removeEventListener(type, callback) {
        this.listeners.set(type, (this.listeners.get(type) ?? []).filter(item => item !== callback));
    }
    emit(type, event = {}) {
        for (const callback of this.listeners.get(type) ?? []) callback(event);
    }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) { return this.attrs[name] ?? null; }
    querySelectorAll() { return this.children; }
    querySelector(selector) { return selector === '.nav-label' ? this.label : null; }
    contains(target) { return this === target || this.children.includes(target); }
    closest(selector) {
        if (selector === '[data-tab]' && this.dataset.tab) return this;
        if (selector === '[data-theme-mode]' && this.dataset.themeMode) return this;
        return null;
    }
    focus() { this.focused = true; }
}

function withGlobals(values, run) {
    const previous = Object.fromEntries(Object.keys(values).map(key => [key, globalThis[key]]));
    Object.assign(globalThis, values);
    try { return run(); }
    finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    }
}

function fakeWindow() {
    const listeners = new Map();
    return {
        innerWidth: 1200,
        listeners,
        addEventListener(type, callback) {
            const items = listeners.get(type) ?? [];
            items.push(callback);
            listeners.set(type, items);
        },
        removeEventListener(type, callback) {
            listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== callback));
        },
        emit(type, event) {
            for (const callback of listeners.get(type) ?? []) callback(event);
        },
    };
}

test('theme preference accepts only the supported modes', () => {
    assert.equal(normalizeThemeMode('system'), 'system');
    assert.equal(normalizeThemeMode('light'), 'light');
    assert.equal(normalizeThemeMode('dark'), 'dark');
    assert.equal(normalizeThemeMode('unknown'), 'system');
    assert.equal(normalizeThemeMode(null), 'system');
});

test('theme menu applies, persists and restores focus after selection', () => {
    const button = new FakeElement();
    const menu = new FakeElement();
    const options = ['light', 'dark', 'system'].map(themeMode => new FakeElement({ themeMode }));
    menu.children = options;
    const control = new FakeElement();
    control.children = [button, menu];
    const root = { dataset: {} };
    const values = new Map();
    const win = fakeWindow();
    const elements = { 'theme-toggle': button, 'theme-menu': menu };

    withGlobals({
        document: { documentElement: root, getElementById: id => elements[id], querySelector: () => control },
        window: win,
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    }, () => {
        const dispose = initTheme();
        assert.equal(root.dataset.theme, 'system');
        assert.equal(options[2].getAttribute('aria-checked'), 'true');

        button.emit('click');
        assert.equal(menu.hidden, false);
        assert.equal(button.getAttribute('aria-expanded'), 'true');
        assert.equal(options[2].focused, true);

        menu.emit('click', { target: options[1] });
        assert.equal(root.dataset.theme, 'dark');
        assert.equal(values.get('fontdiff-theme-mode'), 'dark');
        assert.equal(options[1].getAttribute('aria-checked'), 'true');
        assert.equal(menu.hidden, true);
        assert.equal(button.focused, true);

        button.emit('click');
        win.emit('keydown', { key: 'Escape' });
        assert.equal(menu.hidden, true);
        assert.equal(button.getAttribute('aria-expanded'), 'false');
        dispose();
        assert.equal(button.listeners.get('click').length, 0);
        assert.equal(win.listeners.get('pointerdown').length, 0);
    });
});

test('sidebar preference defaults to expanded unless explicitly stored as true', () => {
    assert.equal(parseSidebarPreference('true'), true);
    assert.equal(parseSidebarPreference('false'), false);
    assert.equal(parseSidebarPreference(null), false);
    assert.equal(parseSidebarPreference('1'), false);
});

test('workspace navigation updates the selected tab and persists sidebar state', () => {
    const shell = new FakeElement();
    const nav = new FakeElement();
    const sidebarToggle = new FakeElement();
    const mobileToggle = new FakeElement();
    const backdrop = new FakeElement();
    const workspaceTitle = new FakeElement();
    const buttons = ['load', 'diff', 'visual', 'map', 'info'].map(tab => new FakeElement({ tab, label: tab.toUpperCase() }));
    nav.children = buttons;
    const elements = {
        'app-shell': shell,
        'tab-bar': nav,
        'sidebar-toggle': sidebarToggle,
        'mobile-nav-toggle': mobileToggle,
        'sidebar-backdrop': backdrop,
        'workspace-title': workspaceTitle,
    };
    const values = new Map();
    const win = fakeWindow();
    const navigations = [];

    withGlobals({
        document: { title: '', getElementById: id => elements[id] },
        window: win,
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    }, () => {
        const controller = initShell(tab => navigations.push(tab));
        controller.setActiveTab('map');
        assert.equal(buttons[3].getAttribute('aria-selected'), 'true');
        assert.equal(buttons[3].tabIndex, 0);
        assert.equal(workspaceTitle.textContent, 'MAP');
        assert.equal(document.title, 'MAP · FontDiff');

        sidebarToggle.emit('click');
        assert.equal(shell.classList.contains('sidebar-collapsed'), true);
        assert.equal(values.get('fontdiff-sidebar-collapsed'), 'true');

        mobileToggle.emit('click');
        assert.equal(shell.classList.contains('mobile-nav-open'), true);
        assert.equal(backdrop.hidden, false);
        nav.emit('click', { target: buttons[1] });
        assert.deepEqual(navigations, ['diff']);
        assert.equal(shell.classList.contains('mobile-nav-open'), false);
        assert.equal(backdrop.hidden, true);

        nav.emit('keydown', { target: buttons[1], key: 'ArrowDown', preventDefault() { this.prevented = true; } });
        assert.deepEqual(navigations, ['diff', 'visual']);
        assert.equal(buttons[2].focused, true);

        mobileToggle.emit('click');
        win.emit('keydown', { key: 'Escape' });
        assert.equal(shell.classList.contains('mobile-nav-open'), false);
        assert.equal(mobileToggle.focused, true);

        controller.dispose();
        assert.equal(win.listeners.get('keydown').length, 0);
        assert.equal(win.listeners.get('resize').length, 0);
    });
});
