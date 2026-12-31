// Host-only reference model of the dependency rules; not compiler evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const registry = JSON.parse(read('conformance/package-dependencies-v1.json'));
const spec = read('language/package-dependencies-v1.md');
const fail = (code, why = '') => { throw Object.assign(new Error(`${code}: ${why}`), { code }); };
const COMPONENT = '[a-z0-9][a-z0-9_-]{0,63}';
const LEVEL = `(?:${COMPONENT}|'(?=[^']{1,128}')${COMPONENT}(?:\\.${COMPONENT})+')`;
const NAME = new RegExp(`^@${LEVEL}\\.${LEVEL}\\.${LEVEL}$`);
const npmName = (name) => name.replace('.', '/');
const VERSION = /^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}$/;
const parts = (v) => v.split('.').map(Number);
const less = (a, b) => { const i = a.findIndex((n, k) => n !== b[k]); return i >= 0 && a[i] < b[i]; };
/** Returns [low, limit] of a range, or null when the text is not a range. */
function range(text) {
  const pair = /^>=(\S+) <(\S+)$/.exec(text);
  if (pair) return VERSION.test(pair[1]) && VERSION.test(pair[2]) && less(parts(pair[1]), parts(pair[2])) ? [parts(pair[1]), parts(pair[2])] : null;
  if (!/^[~^]/.test(text) || !VERSION.test(text.slice(1))) return null;
  const low = parts(text.slice(1)), [major, minor, patch] = low;
  if (text[0] === '~') return [low, [major, minor + 1, 0]];
  return [low, major ? [major + 1, 0, 0] : minor ? [0, minor + 1, 0] : [0, 0, patch + 1]];
}
const accepts = (wanted, version) => {
  const r = range(wanted);
  return r ? !less(parts(version), r[0]) && less(parts(version), r[1]) : wanted === version;
};
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function dependency(name, value, sources = {}, ranges = false) {
  const table = typeof value === 'string' ? { version: value } : value;
  if (!NAME.test(name) || (name.includes("'") && (table.source ?? 'zed') === 'zed')) fail('E_PACKAGE_MANIFEST', name);
  const keys = Object.keys(table);
  if (!keys.length || keys.some((k) => !['path', 'version', 'source', 'npm'].includes(k))) fail('E_PACKAGE_MANIFEST', keys.join());
  if ('version' in table && !VERSION.test(table.version) && !(ranges && range(table.version))) fail('E_PACKAGE_MANIFEST', table.version);
  if ('path' in table && !/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(table.path)) fail('E_PACKAGE_MANIFEST', table.path);
  if ('source' in table && ('path' in table || !(['zed', 'npm'].includes(table.source) || Object.hasOwn(sources, table.source)))) fail('E_PACKAGE_MANIFEST', table.source);
  if ('npm' in table && (table.source !== 'npm' || !/^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/.test(table.npm))) fail('E_PACKAGE_MANIFEST', table.npm);
  return table;
}

/** Returns package names, dependencies first. */
function graph(c) {
  for (const [key, url] of Object.entries(c.sources ?? {})) {
    if (['zed', 'npm'].includes(key) || !/^[a-z][a-z0-9-]{0,31}$/.test(key) || !/^https:\/\/[^\s@?#\\]+$/.test(url)) fail('E_PACKAGE_MANIFEST', key);
  }
  const root = c.packages[registry.root], rootId = `${root.name}@${root.version}`;
  const locked = new Map((c.lock?.packages ?? []).map((p) => [p.name, p]));
  if (c.lock && c.lock.root !== rootId) fail('E_PACKAGE_LOCK', c.lock.root);
  if (c.lock) {
    const { uses, usesSha256 } = c.lock;
    if ((uses !== undefined || c.zpkgLock !== undefined) && (uses !== '.zpkg.lock' || c.zpkgLock === undefined || usesSha256 !== sha256(c.zpkgLock))) fail('E_PACKAGE_LOCK', uses);
    if (uses === undefined && usesSha256 !== undefined) fail('E_PACKAGE_LOCK', 'uses');
  }
  const kind = c.manifest ?? '.atto.pkg.toml', overrides = c.overrides ?? {};
  if ((c.overrides && kind === '.atto.pkg.toml') || Object.values(overrides).some((v) => !VERSION.test(v))) fail('E_PACKAGE_MANIFEST', 'overrides');
  const isApp = ['.atto.toml', '.atto.app.toml'].includes(kind);
  const chosen = new Map(), used = new Set(), order = [], open = new Set();

  const visit = (folder, name, version, entry, source) => {
    const known = chosen.get(name);
    if (known && (known.source !== source || known.folder !== folder || (version && !accepts(version, known.version)))) fail('E_PACKAGE_CONFLICT', name);
    if (open.has(name)) fail('E_PACKAGE_CYCLE', name);
    if (known) return;
    const found = c.packages[folder];
    if (!found) fail('E_PACKAGE_MISSING', folder);
    if (entry?.digestMatches === false) fail('E_PACKAGE_DIGEST', name);
    if (found.name !== name || (version && !accepts(version, found.version))) fail('E_PACKAGE_IDENTITY', found.name);
    chosen.set(name, { folder, version: found.version, source });
    open.add(name);
    const wanted = Object.entries(found.dependencies).map(([n, v]) => [n, dependency(n, v, c.sources, isApp && folder === registry.root)]).sort((a, b) => byName(a[0], b[0]));
    if (entry) {
      if (wanted.some(([, t]) => 'path' in t)) fail('E_PACKAGE_LOCK', 'path in a locked package');
      if (wanted.map(([n, t]) => `${n}@${t.version}`).join() !== entry.deps.join()) fail('E_PACKAGE_LOCK', 'deps');
    }
    for (const [n, t] of wanted) {
      const version = overrides[n] ?? t.version;
      if ('path' in t) { visit(posix.join(folder, t.path), n, version); continue; }
      const pin = locked.get(n);
      if (!pin || !accepts(version, pin.version)) fail('E_PACKAGE_LOCK', n);
      const vendor = /^vendor:([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*)$/.exec(pin.source);
      if (!vendor || vendor[1].split('/').some((s) => /^\.\.?$/.test(s))) fail('E_PACKAGE_LOCK', pin.source);
      used.add(n);
      visit(posix.join(registry.root, vendor[1]), n, version, pin, t.source ?? 'zed');
    }
    open.delete(name);
    order.push(name);
  };
  visit(registry.root, root.name, root.version);
  for (const name of locked.keys()) if (!used.has(name)) fail('E_PACKAGE_LOCK', `unused ${name}`);
  for (const name of Object.keys(overrides)) if (!chosen.has(name)) fail('E_PACKAGE_MANIFEST', `unused override ${name}`);
  return order;
}

function select(c) {
  const { exports, dependencies } = registry.importTable;
  const namespaces = c.namespaces ?? registry.importTable.namespaces;
  const [name, ...rest] = c.source.split('/'), subpath = rest.join('/');
  if ((c.from ?? 'zed') !== (dependencies[name] ?? '')) fail('E_PACKAGE_UNDECLARED', name);
  let key = c.selector;
  if (subpath) {
    if (key === 'default' || !Object.hasOwn(exports, subpath)) fail('E_PACKAGE_NAMESPACE', subpath);
    key = exports[subpath];
  } else if (!Object.hasOwn(namespaces, key) && key.includes('.')) {
    const last = key.split('.').pop();
    const matches = Object.keys(namespaces).filter((n) => n !== 'default' && n.split('.').pop() === last);
    key = matches.length === 1 ? matches[0] : key;
  }
  if (!Object.hasOwn(namespaces, key)) fail('E_PACKAGE_NAMESPACE', key);
  return namespaces[key];
}

const attempt = (f) => { try { return { value: f() }; } catch (e) { if (!e.code) throw e; return { error: e.code }; } };

for (const c of registry.graphs) {
  test(`graph: ${c.id}`, () => {
    const got = attempt(() => graph(c));
    assert.deepEqual(got, c.error ? { error: c.error } : { value: c.graph });
    // The order of tables and lock entries must not matter.
    const flipped = structuredClone(c);
    for (const p of Object.values(flipped.packages)) p.dependencies = Object.fromEntries(Object.entries(p.dependencies).reverse());
    flipped.lock?.packages.reverse();
    assert.deepEqual(attempt(() => graph(flipped)), got);
  });
}

for (const c of registry.imports) {
  test(`import: ${c.id}`, () => {
    assert.deepEqual(attempt(() => select(c)), c.error ? { error: c.error } : { value: c.file });
  });
}

for (const c of registry.npmNames) {
  test(`npm name: ${c.name}`, () => {
    assert.match(c.name, NAME);
    assert.equal(npmName(c.name), c.npm);
  });
}

test('tree digest vector', () => {
  const sha = (b) => createHash('sha256').update(b).digest();
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const files = Object.entries(registry.treeDigest.files).sort((a, b) => byName(a[0], b[0]));
  const bytes = [Buffer.from('atto-dependency-tree-v1\0'), u64(files.length)];
  for (const [path, text] of files) bytes.push(u64(path.length), Buffer.from(path), sha(text));
  assert.equal(sha(Buffer.concat(bytes)).toString('hex'), registry.treeDigest.sha256);
});

test('ids are unique, and the document lists every code the cases use', () => {
  for (const list of [registry.graphs, registry.imports]) assert.equal(new Set(list.map((c) => c.id)).size, list.length);
  const codes = new Set([...registry.graphs, ...registry.imports].map((c) => c.error).filter(Boolean));
  for (const code of codes) assert.match(spec, new RegExp(`\`${code}\``));
  assert.equal(codes.size, spec.match(/^\| `E_PACKAGE_/gm).length);
  assert.match(spec, /\*\*Status: TARGET/);
  assert.equal(registry.status, 'target-not-backend-proof');
});
