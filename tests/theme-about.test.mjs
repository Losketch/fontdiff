import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../src/web/preferences/locales/en.js';
import zhCN from '../src/web/preferences/locales/zh-CN.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/web/preferences/theme.css');
const tokenMap = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map(([, key, value]) => [key, value]));
const palettes = [...css.matchAll(/:root[^{}]*\{([^{}]+)\}/g)].map(([, block]) => tokenMap(block));

function luminance(hex) {
    const values = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}
function contrast(a, b) {
    const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (values[0] + 0.05) / (values[1] + 0.05);
}

test('theme mode palettes have matching roles and identical system dark colors', () => {
    assert.equal(palettes.length, 3);
    const [light, dark, systemDark] = palettes;
    assert.deepEqual(Object.keys(light), Object.keys(dark));
    assert.deepEqual(dark, systemDark);
    for (const role of ['primary', 'secondary', 'tertiary', 'error', 'surface', 'surface-container-highest', 'outline']) {
        assert.ok(light[`md-sys-color-${role}`], role);
    }
});

test('theme foreground and background roles meet 4.5:1 text contrast', () => {
    for (const tokens of palettes.slice(0, 2)) {
        const color = role => tokens[`md-sys-color-${role}`];
        for (const role of ['primary', 'secondary', 'tertiary', 'error', 'primary-container', 'secondary-container', 'tertiary-container', 'error-container']) {
            assert.ok(contrast(color(role), color(`on-${role}`)) >= 4.5, role);
        }
        for (const surface of ['surface', 'surface-container-low', 'surface-container', 'surface-container-high', 'surface-container-highest']) {
            for (const foreground of ['on-surface', 'on-surface-variant', 'primary', 'error']) {
                assert.ok(contrast(color(surface), color(foreground)) >= 4.5, `${foreground} on ${surface}`);
            }
        }
        for (const role of ['old', 'new']) {
            assert.ok(contrast(color('surface'), tokens[`app-legend-${role}`]) >= 4.5, `legend ${role}`);
        }
    }
});

test('About page has complete bilingual translations', () => {
    const html = read('../src/web/pages/info/index.html');
    const keys = [...html.matchAll(/data-i18n(?:-[\w-]+)?="([^"]+)"/g)].map(([, key]) => key);
    assert.deepEqual(keys, ['info.license']);
    for (const key of keys) {
        assert.ok(en[key]?.trim(), `English: ${key}`);
        assert.ok(zhCN[key]?.trim(), `Chinese: ${key}`);
    }
    assert.equal(en['nav.info'], 'About');
    assert.equal(zhCN['nav.info'], '关于');
});
