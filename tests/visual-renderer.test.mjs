import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareCoverage, wrapLines } from '../src/web/pages/visual/renderer.js';

const mask = (...alphas) => new Uint8ClampedArray(alphas.flatMap(a => [0, 0, 0, a]));

test('counts coverage and alpha differences independently of overlay colors', () => {
    assert.deepEqual(compareCoverage(mask(0, 255, 128, 64, 0), mask(0, 255, 64, 0, 255)), {
        union: 4, shared: 2, oldOnly: 1, newOnly: 1, changed: 3,
        coverageDelta: 383, coverageUnion: 702,
    });
});

test('identical and empty masks have no differences', () => {
    const a = mask(0, 255, 128);
    assert.equal(compareCoverage(a, a).changed, 0);
    assert.equal(compareCoverage(a, a).coverageDelta, 0);
    assert.deepEqual(compareCoverage(mask(0), mask(0)), {
        union: 0, shared: 0, oldOnly: 0, newOnly: 0, changed: 0,
        coverageDelta: 0, coverageUnion: 0,
    });
});

// Width is measured once for both faces; never split a grapheme cluster.
test('wraps on word boundaries, preserving explicit and empty lines', () => {
    const lines = wrapLines(['ab cd', '', 'ef'], 3, s => s.length);
    assert.deepEqual(lines, ['ab ', 'cd', '', 'ef']);
});

test('long words split into graphemes without losing text', () => {
    const input = 'a👩‍💻b';
    const lines = wrapLines([input], 2, s => [...s].length);
    assert.deepEqual(lines, ['a', '👩‍💻', 'b']);
    assert.equal(lines.join(''), input);
    assert.deepEqual(wrapLines([input], Infinity, () => { throw Error('unexpected measurement'); }), [input]);
});
