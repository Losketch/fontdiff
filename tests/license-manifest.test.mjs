import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import manifest from '../scripts/license-manifest.cjs';
import en from '../src/web/preferences/locales/en.js';
import zhCN from '../src/web/preferences/locales/zh-CN.js';

const { safeHomepage, licenseLabel, collectNpm, collectCargo, mergeEntries, collectLicenses, renderAboutPage } = manifest;
function fixture(t) {
    const root = mkdtempSync(path.join(tmpdir(), 'fontdiff-licenses-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const write = (name, content) => {
        const file = path.join(root, name);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
        return file;
    };
    function npm(dir, meta, notices = {}) {
        write(`${dir}/package.json`, meta);
        for (const [name, content] of Object.entries(notices)) write(`${dir}/${name}`, content);
        const resource = write(`${dir}/dist/index.js`, 'export {};');
        return { nameForCondition: () => resource };
    }
    function cargo(name, version, extra = {}, notices = {}) {
        const dir = `cargo/${name}-${version}`;
        const manifest_path = write(`${dir}/Cargo.toml`, '[package]');
        for (const [file, content] of Object.entries(notices)) write(`${dir}/${file}`, content);
        return { id: `${name}@${version}`, name, version, manifest_path, source: 'registry+https://example.org', ...extra };
    }
    return { root, write, npm, cargo };
}
const compilationOf = (...chunks) => ({ chunks, chunkGraph: { getChunkModulesIterable: chunk => chunk }, fileDependencies: new Set(), warnings: [] });
const normal = pkg => ({ pkg: pkg.id, dep_kinds: [{ kind: null, target: null }] });

test('safe URLs use homepage, repository fallback and only HTTP(S)', () => {
    assert.equal(safeHomepage('javascript:alert(1)', { url: 'git+https://example.org/pkg.git' }), 'https://example.org/pkg.git');
    assert.equal(safeHomepage('github:foo/bar'), 'https://github.com/foo/bar');
    assert.equal(safeHomepage('https://user:secret@example.org/'), null);
    assert.equal(safeHomepage('data:text/html,evil'), null);
    assert.equal(licenseLabel({ license: 'MIT OR Apache-2.0' }), 'MIT OR Apache-2.0');
    assert.equal(licenseLabel({ licenses: [{ type: 'MIT' }, { type: 'BSD-3-Clause' }] }), 'MIT; BSD-3-Clause');
    assert.equal(licenseLabel({}), null);
});

test('npm follows emitted chunks, scoped pnpm packages and concatenated modules, preserving versions', t => {
    const f = fixture(t);
    const a = f.npm('node_modules/.pnpm/@scope+dep@1.0.0/node_modules/@scope/dep', { name: '@scope/dep', version: '1.0.0', license: 'MIT', homepage: 'https://example.org' }, { 'LICENSE': 'first' });
    const b = f.npm('node_modules/.pnpm/@scope+dep@2.0.0/node_modules/@scope/dep', { name: '@scope/dep', version: '2.0.0', license: 'Apache-2.0' }, { 'LICENSE-APACHE': 'second', 'NOTICE': 'copyright notice' });
    const c = f.npm('node_modules/other', { name: 'other', version: '3.0.0', license: 'SEE LICENSE IN terms.txt' }, { 'terms.txt': 'custom notice' });
    f.npm('node_modules/build-only', { name: 'build-only', version: '1.0.0', license: 'MIT' });
    const local = { nameForCondition: () => f.write('src/index.js', '') };
    const tracked = new Set();
    const entries = mergeEntries(collectNpm(compilationOf([a, { rootModule: a, modules: new Set([a, b, local]) }], [c, b]), file => tracked.add(file)));
    assert.deepEqual(entries.map(({ name, version }) => `${name}@${version}`), ['@scope/dep@1.0.0', '@scope/dep@2.0.0', 'other@3.0.0']);
    assert.equal(entries[0].notices[0].text, 'first');
    assert.deepEqual(entries[1].notices.map(n => n.name), ['LICENSE-APACHE', 'NOTICE']);
    assert.equal(entries[2].notices[0].text, 'custom notice');
    assert.ok([...tracked].some(file => file.endsWith('terms.txt')));
});

test('npm explicit license paths cannot disclose external files', t => {
    const f = fixture(t);
    f.write('secret.txt', 'not a notice');
    const mod = f.npm('node_modules/evil', { name: 'evil', version: '1', license: 'SEE LICENSE IN ../../secret.txt' });
    assert.deepEqual(collectNpm(compilationOf([mod]))[0].notices, []);
});

test('Cargo walks only normal reachable dependencies, retaining versions and declared license files', t => {
    const f = fixture(t);
    const root = f.cargo('root', '1');
    const a = f.cargo('a', '1', { license: 'MIT OR Apache-2.0', repository: 'https://example.org/a' }, { 'LICENSE-MIT': 'mit', 'LICENSE-APACHE': 'apache' });
    const b = f.cargo('b', '1', { license_file: 'terms', homepage: 'https://example.org/b' }, { terms: 'custom' });
    const build = f.cargo('build-only', '1');
    const dev = f.cargo('dev-only', '1');
    const unrelated = f.cargo('unrelated', '1');
    const node = (pkg, deps) => ({ id: pkg.id, deps });
    const metadata = { packages: [root, a, b, build, dev, unrelated], resolve: { root: root.id, nodes: [
        node(root, [normal(a), { pkg: build.id, dep_kinds: [{ kind: 'build' }] }, { pkg: dev.id, dep_kinds: [{ kind: 'dev' }] }]),
        node(a, [normal(b)]), node(b, [normal(a)]), node(build, [normal(unrelated)]), node(dev, []), node(unrelated, []),
    ] } };
    const result = collectCargo(metadata);
    assert.deepEqual(result.map(entry => entry.name), ['a', 'b']);
    assert.equal(result[0].license, 'MIT OR Apache-2.0');
    assert.equal(result[1].license, null);
    assert.deepEqual(result[1].notices, [{ name: 'terms', text: 'custom' }]);
});

test('merge keeps distinct licenses, versions, ecosystems and notices without repeated copies', () => {
    const a = { ecosystem: 'npm', name: 'pkg', version: '1', license: 'MIT', homepage: null, notices: [{ name: 'LICENSE', text: 'first' }] };
    const b = { ...a, notices: [{ name: 'LICENSE', text: 'second' }] };
    const result = mergeEntries([a, a, b, { ...a, ecosystem: 'Rust' }, { ...a, version: '2' }]);
    assert.equal(result.length, 3);
    assert.equal(result.find(entry => entry.ecosystem === 'npm' && entry.version === '1').notices.length, 2);
});

test('FontDiff first, metadata collected from actual manifests; missing Cargo warns but allows npm build', t => {
    const f = fixture(t);
    f.write('package.json', { name: 'fontdiff', license: 'ISC', homepage: 'https://example.org/fontdiff' });
    f.write('LICENSE', 'ISC project notice');
    const mod = f.npm('node_modules/aaa', { name: 'aaa', version: '1', license: 'MIT' });
    const compilation = compilationOf([mod]);
    const entries = collectLicenses(compilation, f.root, (cmd, args, opts) => {
        assert.equal(cmd, 'cargo');
        assert.deepEqual(args, ['metadata', '--format-version', '1', '--locked', '--offline', '--filter-platform', 'wasm32-unknown-unknown']);
        assert.equal(opts.cwd, f.root);
        return { error: { code: 'ENOENT' } };
    });
    assert.deepEqual(entries.map(entry => entry.name), ['FontDiff', 'aaa']);
    assert.equal(entries[0].license, 'ISC');
    assert.equal(entries[0].notices[0].text, 'ISC project notice');
    assert.match(compilation.warnings[0].message, /npm notices only/);
});

test('generated HTML contains only dynamic entries, safely escapes metadata and notices, and is bilingual', () => {
    const template = readFileSync(new URL('../src/web/pages/info/index.html', import.meta.url), 'utf8');
    const entry = { name: '<script>evil</script>', version: '"v"', ecosystem: 'npm', homepage: 'javascript:alert(1)', license: null, notices: [{ name: '<LICENSE>', text: '</pre><script>bad</script>\n    text' }] };
    const html = renderAboutPage(template, [entry]);
    assert.equal((html.match(/class="license-entry"/g) ?? []).length, 1);
    assert.doesNotMatch(html, /<script>|javascript:|FONTDIFF_LICENSES/);
    assert.match(html, /&lt;\/pre&gt;&lt;script&gt;bad&lt;\/script&gt;/);
    assert.match(html, /\n    text/);
    for (const [, key] of html.matchAll(/data-i18n="([^"]+)"/g)) {
        assert.ok(en[key], `en ${key}`);
        assert.ok(zhCN[key], `zh-CN ${key}`);
    }
    assert.throws(() => renderAboutPage('<div/>', [entry]), /exactly one/);
});

test('successful Cargo resolution is merged into the same sorted list without hard-coded entries', t => {
    const f = fixture(t);
    f.write('package.json', { name: 'fontdiff', license: 'ISC', homepage: 'https://example.org/fontdiff' });
    f.write('LICENSE', 'ISC project notice');
    const npm = f.npm('node_modules/zzz', { name: 'zzz', version: '1', license: 'MIT' });
    const root = f.cargo('root', '1');
    const rust = f.cargo('aaa', '2', { license: 'BSD-3-Clause' });
    const metadata = { packages: [root, rust], resolve: { root: root.id, nodes: [{ id: root.id, deps: [normal(rust)] }, { id: rust.id, deps: [] }] } };
    const compilation = compilationOf([npm]);
    const entries = collectLicenses(compilation, f.root, () => ({ status: 0, stdout: JSON.stringify(metadata) }));
    assert.deepEqual(entries.map(entry => [entry.name, entry.ecosystem]), [['FontDiff', ''], ['aaa', 'Rust'], ['zzz', 'npm']]);
    assert.equal(compilation.warnings.length, 0);
});
