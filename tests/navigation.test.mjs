import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, formatRoute, singleCodepoint } from '../src/web/app/navigation.js';
import { lookupGid } from '../src/web/fonts/map-data.js';
import { CATEGORIES, locateDifference } from '../src/web/pages/diff/location.js';
import { createFontMaps } from '../src/web/fonts/font-maps.js';

test('routes round trip with supplementary and zero codepoints, preserving font slots', () => {
    for (const tab of ['map', 'visual', 'diff']) {
        for (const slot of ['old', 'new']) {
            for (const cp of [0, 65, 0x1F600, 0x10FFFF]) {
                const route = { tab, slot, cp };
                assert.deepEqual(parseRoute(formatRoute(route)), route);
            }
        }
    }
    assert.deepEqual(parseRoute('#map'), { tab: 'map' });
    assert.deepEqual(parseRoute('#map?cp=0000'), { tab: 'map', slot: 'old', cp: 0 });
});

test('malformed or unknown routes cannot introduce invalid tab names, slots or codepoints', () => {
    assert.deepEqual(parseRoute('#bad?font=new&cp=0041'), { tab: 'load' });
    assert.deepEqual(parseRoute('#map?font=foo&cp=D800'), { tab: 'map' });
    assert.deepEqual(parseRoute('#map?font=new&cp=110000'), { tab: 'map', slot: 'new' });
    assert.deepEqual(parseRoute('#diff?cp=0041xyz'), { tab: 'diff' });
    assert.deepEqual(parseRoute('#info?font=new&cp=0041'), { tab: 'info' });
});

test('single-character navigation accepts spaces and supplementary scalars but not sequences', () => {
    assert.equal(singleCodepoint(' '), 32);
    assert.equal(singleCodepoint('😀'), 0x1F600);
    assert.equal(singleCodepoint('A\u0301'), null);
    assert.equal(singleCodepoint('AB'), null);
    assert.equal(singleCodepoint(''), null);
    assert.equal(singleCodepoint('\uD800'), null);
});

test('cmap aliases resolve to the correct slot-specific GID and exact Diff row', () => {
    const pairs = new Uint32Array([0, 9, 65, 40, 66, 40, 0x1F600, 100]);
    assert.equal(lookupGid(pairs, 66), 40);
    assert.equal(lookupGid(pairs, 0), 9);
    assert.equal(lookupGid(pairs, 67), null);
    assert.equal(lookupGid(pairs, 0x1F600), 100);
    assert.equal(lookupGid(pairs, 0x10FFFF), null);
    const changes = Object.fromEntries(CATEGORIES.map(([key]) => [key, []]));
    changes.changed = Array.from({ length: 102 }, (_, i) => ({ old: { gid: i + 1000 }, new: { gid: i + 2000 } }));
    changes.changed[101] = { old: { gid: 40, codepoint: 65 }, new: { gid: 8, codepoint: 65 } };
    changes.added = [{ old: null, new: { gid: 40, codepoint: 66 } }];
    assert.deepEqual(locateDifference({ changes }, 'old', lookupGid(pairs, 66)), { key: 'changed', index: 101 });
    assert.deepEqual(locateDifference({ changes }, 'new', 40), { key: 'added', index: 0 });
    assert.equal(locateDifference({ changes }, 'old', 8), null);
    assert.equal(locateDifference({ changes }, 'other', 40), null);
});

const tick = () => new Promise(resolve => setImmediate(resolve));
const bytes = n => new Uint8Array([n]);
const font = bytes => ({ bytes });

test('shared cmap cache serializes requests, reuses results and discards stale replies', async () => {
    const requests = [];
    const cache = createFontMaps({ fontMap: data => new Promise(resolve => requests.push({ data, resolve })) }, () => {});
    const a = bytes(1), b = bytes(2), c = bytes(3);
    cache.sync({ old: font(a), new: font(b) });
    const first = cache.ensure('old');
    assert.equal(cache.ensure('new').status, 'idle');
    assert.equal(cache.ensure('old'), first);
    await tick();
    assert.equal(requests.length, 1);
    cache.sync({ old: font(c), new: font(b) });
    requests[0].resolve(new Uint32Array([65, 1]));
    await tick();
    assert.equal(cache.get('old').status, 'idle');
    assert.equal(first.status, 'loading');
    cache.ensure('old');
    await tick();
    assert.equal(requests[1].data, c);
    requests[1].resolve(new Uint32Array([66, 2]));
    await tick();
    const loaded = cache.ensure('old');
    assert.equal(loaded.status, 'ready');
    assert.equal(lookupGid(loaded.pairs, 66), 2);
    assert.equal(requests.length, 2);
    cache.ensure('new');
    await tick();
    cache.dispose();
    requests[2].resolve(new Uint32Array([67, 3]));
    await tick();
    assert.equal(cache.get('new'), null);
});

test('failed cmap requests do not retry indefinitely and replacing a font enables a new request', async t => {
    t.mock.method(console, 'error', () => {});
    let calls = 0;
    const cache = createFontMaps({ fontMap: async () => { calls++; return calls === 1 ? new Uint32Array([65]) : new Uint32Array([65, 1]); } }, () => {});
    cache.sync({ old: font(bytes(1)), new: null });
    cache.ensure('old');
    await tick();
    assert.equal(cache.get('old').status, 'failed');
    cache.ensure('old');
    await tick();
    assert.equal(calls, 1);
    cache.sync({ old: font(bytes(2)), new: null });
    cache.ensure('old');
    await tick();
    assert.equal(cache.get('old').status, 'ready');
    assert.equal(calls, 2);
});
