// Build-time notices, based on the actual Webpack chunks and Cargo's resolved
// WASM dependency graph. No registry requests or generated source files.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const MARKER = '<!-- FONTDIFF_LICENSES -->';
const NOTICE_FILE = /^(?:licen[cs]e|copying|notice|copyright)(?:$|[._-])/i;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function safeHomepage(...values) {
    for (let value of values) {
        if (typeof value === 'object' && value !== null) value = value.url;
        if (typeof value !== 'string' || !value.trim()) continue;
        value = value.trim().replace(/^git\+/, '').replace(/^git:\/\//, 'https://')
            .replace(/^github:([\w.-]+\/[\w.-]+)$/, 'https://github.com/$1')
            .replace(/^git@github\.com:/, 'https://github.com/');
        try {
            const url = new URL(value);
            if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
        } catch { /* Try the next candidate. */ }
    }
    return null;
}

function licenseLabel(meta) {
    const value = meta.license;
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value?.type === 'string' && value.type.trim()) return value.type.trim();
    if (Array.isArray(meta.licenses)) {
        const labels = meta.licenses.map(item => typeof item === 'string' ? item : item?.type).filter(Boolean);
        if (labels.length) return labels.join('; ');
    }
    return null;
}

function readNotices(dir, track, explicitFile) {
    const realDir = fs.realpathSync(dir);
    const files = new Set();
    function add(file) {
        // Never disclose files outside the installed package through a
        // dependency-controlled license-file value or symlink.
        if (!fs.existsSync(file)) return;
        const realFile = fs.realpathSync(file);
        const relative = path.relative(realDir, realFile);
        if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return;
        if (fs.statSync(realFile).isFile()) files.add(file);
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (NOTICE_FILE.test(entry.name) && (entry.isFile() || entry.isSymbolicLink())) add(path.join(dir, entry.name));
    }
    if (typeof explicitFile === 'string' && explicitFile) add(path.resolve(dir, explicitFile));
    return [...files].sort(compare).map(file => {
        track(file);
        return { name: path.basename(file), text: fs.readFileSync(file, 'utf8') };
    });
}

// pnpm's real paths contain a second node_modules inside its virtual store;
// use the nearest package boundary, not the root package's declared range.
function npmPackageDirectory(resource) {
    if (typeof resource !== 'string' || !path.isAbsolute(resource)) return null;
    const parts = resource.split(path.sep);
    const index = parts.lastIndexOf('node_modules');
    if (index < 0) return null;
    const name = parts[index + 1];
    if (!name || name.startsWith('.')) return null;
    const end = index + (name.startsWith('@') ? 3 : 2);
    if (parts.length <= end) return null;
    return parts.slice(0, end).join(path.sep) || path.sep;
}

function collectNpm(compilation, track = () => {}) {
    const visited = new Set();
    const directories = new Set();
    const entries = [];
    function visit(module) {
        if (!module || visited.has(module)) return;
        visited.add(module);
        // Production scope hoisting combines modules into ConcatenatedModule.
        if (module.modules && typeof module.modules[Symbol.iterator] === 'function') {
            for (const child of module.modules) visit(child);
        }
        visit(module.rootModule);
        const resource = module.nameForCondition?.() ?? module.resourceResolveData?.path ?? module.resource;
        const dir = npmPackageDirectory(resource);
        if (!dir || directories.has(dir)) return;
        directories.add(dir);
        const manifest = path.join(dir, 'package.json');
        track(manifest);
        const meta = readJson(manifest);
        if (!meta.name || !meta.version) throw new Error(`Missing npm package identity: ${manifest}`);
        entries.push({ ecosystem: 'npm', name: meta.name, version: meta.version,
            homepage: safeHomepage(meta.homepage, meta.repository, `https://www.npmjs.com/package/${meta.name}`),
            license: licenseLabel(meta), notices: readNotices(dir, track, /^SEE LICENSE IN (.+)$/i.exec(licenseLabel(meta) ?? '')?.[1]) });
    }
    for (const chunk of compilation.chunks) {
        for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) visit(module);
    }
    return entries;
}

function collectCargo(metadata, track = () => {}) {
    const { resolve, packages } = metadata;
    if (!resolve?.root) throw new Error('Cargo metadata has no root package');
    const nodes = new Map(resolve.nodes.map(node => [node.id, node]));
    const manifests = new Map(packages.map(pkg => [pkg.id, pkg]));
    const visited = new Set([resolve.root]);
    const queue = [resolve.root];
    const entries = [];
    for (let i = 0; i < queue.length; i++) {
        const id = queue[i];
        const node = nodes.get(id);
        if (!node) throw new Error(`Missing Cargo resolve node: ${id}`);
        for (const dep of node.deps) {
            // --filter-platform has already narrowed target-specific edges.
            // Ignore build and dev-only dependencies, including their subtrees.
            if (!dep.dep_kinds.some(kind => kind.kind === null || kind.kind === 'normal') || visited.has(dep.pkg)) continue;
            visited.add(dep.pkg);
            queue.push(dep.pkg);
            const pkg = manifests.get(dep.pkg);
            if (!pkg) throw new Error(`Missing Cargo package: ${dep.pkg}`);
            track(pkg.manifest_path);
            entries.push({ ecosystem: 'Rust', name: pkg.name, version: pkg.version,
                homepage: safeHomepage(pkg.homepage, pkg.repository, pkg.documentation,
                    pkg.source?.startsWith('registry+') ? `https://crates.io/crates/${pkg.name}` : null),
                license: licenseLabel(pkg), notices: readNotices(path.dirname(pkg.manifest_path), track, pkg.license_file) });
        }
    }
    return entries;
}

function mergeEntries(entries) {
    const result = new Map();
    for (const entry of entries) {
        // Include version and ecosystem. Do not discard differing license texts
        // even if two copies have the same name/version (e.g. peer variants).
        const key = JSON.stringify([entry.ecosystem, entry.name, entry.version, entry.license, entry.homepage]);
        const previous = result.get(key);
        if (!previous) result.set(key, { ...entry, notices: [...entry.notices] });
        else for (const notice of entry.notices) {
            if (!previous.notices.some(item => item.name === notice.name && item.text === notice.text)) previous.notices.push(notice);
        }
    }
    for (const entry of result.values()) entry.notices.sort((a, b) => compare(a.name, b.name) || compare(a.text, b.text));
    return [...result.values()].sort((a, b) => compare(a.name.toLowerCase(), b.name.toLowerCase()) || compare(a.name, b.name)
        || compare(a.ecosystem, b.ecosystem) || compare(a.version, b.version) || compare(a.license ?? '', b.license ?? '') || compare(a.homepage ?? '', b.homepage ?? ''));
}

function collectLicenses(compilation, root, run = spawnSync) {
    const track = file => compilation.fileDependencies.add(file);
    const rootManifest = path.join(root, 'package.json');
    track(rootManifest);
    track(path.join(root, 'Cargo.toml'));
    track(path.join(root, 'Cargo.lock'));
    track(path.join(root, 'pnpm-lock.yaml'));
    const meta = readJson(rootManifest);
    const project = { ecosystem: '', name: 'FontDiff', version: '', homepage: safeHomepage(meta.homepage, meta.repository),
        license: licenseLabel(meta), notices: readNotices(root, track, 'LICENSE') };
    if (!project.license || !project.notices.length) throw new Error('Missing project license metadata or notice');
    const npm = collectNpm(compilation, track);
    if (!npm.length) throw new Error('No npm packages found in Webpack output; cannot generate dependency notices');
    let rust = [];
    // wasm-pack builds with default features in the existing deployment flow.
    // Offline + locked makes this a local read; it cannot update Cargo.lock.
    const cargo = run('cargo', ['metadata', '--format-version', '1', '--locked', '--offline', '--filter-platform', 'wasm32-unknown-unknown'],
        { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true });
    if (cargo.error?.code === 'ENOENT') {
        compilation.warnings.push(new Error('Cargo not installed; About contains npm notices only.'));
    } else if (cargo.error || cargo.status !== 0) {
        // Don't silently misrepresent a failed dependency resolution as complete.
        compilation.warnings.push(new Error(`Cargo dependency metadata unavailable; About contains npm notices only. ${cargo.error?.message ?? cargo.stderr?.trim() ?? ''}`));
    } else {
        rust = collectCargo(JSON.parse(cargo.stdout), track);
    }
    return [project, ...mergeEntries([...npm, ...rust])];
}

function renderEntry(entry) {
    const name = escapeHtml(entry.name);
    const homepage = safeHomepage(entry.homepage);
    const title = homepage ? `<a href="${escapeHtml(homepage)}">${name}</a>` : name;
    const version = entry.version ? ` <span class="license-version">${escapeHtml(entry.version)}</span>` : '';
    const ecosystem = entry.ecosystem ? `<span class="license-ecosystem">${escapeHtml(entry.ecosystem)}</span>` : '';
    const license = entry.license ? escapeHtml(entry.license) : entry.notices.length
        ? '<span data-i18n="info.licenseFileOnly">See license text</span>'
        : '<span data-i18n="info.licenseUnknown">Not declared</span>';
    const notices = entry.notices.map(file => `<section class="license-notice"><h4>${escapeHtml(file.name)}</h4><pre>${escapeHtml(file.text)}</pre></section>`).join('');
    const details = notices ? `<details class="license-details"><summary data-i18n="info.licenseText">License and notices</summary>${notices}</details>` : '';
    return `<li class="license-entry"><div class="license-heading"><h3>${title}${version}</h3>${ecosystem}</div><div class="license-expression">${license}</div>${details}</li>`;
}

function renderAboutPage(template, entries) {
    if (template.split(MARKER).length !== 2) throw new Error('About template must contain exactly one license marker');
    return template.replace(MARKER, () => entries.map(renderEntry).join('\n'));
}

module.exports = { safeHomepage, licenseLabel, collectNpm, collectCargo, mergeEntries, collectLicenses, renderAboutPage };
