import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, UNICODE_VERSION } from '../src/web/fonts/unicode-blocks.js';
import { formatCodepoint, groupMappings, locateCodepoint, parseCodepoint, MAP_PAGE_SIZE } from '../src/web/fonts/map-data.js';

const pairs = (...entries) => new Uint32Array(entries.flat());

test('Unicode 17 blocks are ordered, non-overlapping and include the newest CJK block', () => {
    assert.equal(UNICODE_VERSION, '17.0.0');
    assert.equal(BLOCKS.length, 346);
    for (let i = 0; i < BLOCKS.length; i++) {
        const [start, end] = BLOCKS[i];
        assert.ok(start <= end && end <= 0x10FFFF);
        if (i) assert.ok(BLOCKS[i-1][1] < start);
    }
    assert.ok(BLOCKS.some(([start,,name]) => start === 0x323B0 && name === 'CJK Unified Ideographs Extension J'));
});

test('groups mapped characters by block, preserves aliases and sorts gaps first', () => {
    const data = pairs([0x41, 5], [0x42, 5], [0x2FE0, 6], [0x4E00, 7], [0x1F600, 8], [0x323B0, 9]);
    const groups = groupMappings(data);
    assert.deepEqual(groups.map(g => g.name), ['Undefined Characters', 'Basic Latin', 'CJK Unified Ideographs', 'Emoticons', 'CJK Unified Ideographs Extension J']);
    assert.equal(groups[1].offsets.length, 2);
    assert.equal(locateCodepoint(data, groups, 0x42).gid, 5);
    assert.equal(locateCodepoint(data, groups, 0x2FE0).group.id, -1);
    assert.equal(locateCodepoint(data, groups, 0x43), null);
});

test('500-character pages and locating supplementary codepoints', () => {
    const data = new Uint32Array(Array.from({length: 1001}, (_, i) => [0x20000 + i, i + 1]).flat());
    const groups = groupMappings(data);
    for (const [i, page] of [[0,0],[499,0],[500,1],[999,1],[1000,2]]) {
        const found = locateCodepoint(data, groups, 0x20000 + i);
        assert.equal(found.page, page);
        assert.equal(found.index % MAP_PAGE_SIZE, i % 500);
        assert.equal(found.gid, i + 1);
    }
});

test('search accepts literal, supplementary, whitespace and explicit hex; rejects non-scalars', () => {
    for (const [input, expected] of [['A',65], ['漢',0x6F22], ['😀',0x1F600], [' ',32], ['U+0041',65], ['$0041',65], ['0x1F600',0x1F600], ['0041',65], ['  U+0041  ',65]]) {
        assert.equal(parseCodepoint(input), expected, input);
    }
    for (const input of ['', 'U+D800', 'U+110000', 'U+-1', 'U+GHI', 'ab cd', '😀😀']) assert.equal(parseCodepoint(input), null, input);
    assert.equal(formatCodepoint(0x41), 'U+0041');
    assert.equal(formatCodepoint(0x1F600), 'U+1F600');
});

test('empty maps and malformed Worker data', () => {
    assert.deepEqual(groupMappings(new Uint32Array()), []);
    for (const data of [[], new Uint32Array([65]), pairs([65,0]), pairs([66,1],[65,2]), pairs([65,1],[65,2]), pairs([0xD800,1]), pairs([0x110000,1])]) {
        assert.throws(() => groupMappings(data), TypeError);
    }
});
