// Host-only reference model of the path rules; not compiler evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const registry = JSON.parse(read('conformance/import-path-resolution-v1.json'));
const spec = read('language/import-path-resolution-v1.md');
// The second name stands for the migration manifest of chapter 9.
const MANIFESTS = ['.atto.pkg.toml', '.legacy.pkg.toml'];
const ROOT = '/work/app';
const fail = (code) => { throw Object.assign(new Error(code), { code }); };

/** A disk in memory. With foldCase it opens any spelling, as macOS and Windows do. */
class Disk {
  constructor(files, links, foldCase) {
    this.key = (s) => (foldCase ? s.toLowerCase() : s);
    this.nodes = new Map([['/', { kind: 'folder', names: [] }]]);
    for (const file of files) this.put(file, { kind: 'file' });
    for (const [path, target] of Object.entries(links)) this.put(path, { kind: 'link', target });
  }
  put(path, node) {
    const parent = posix.dirname(path), found = this.nodes.get(this.key(parent));
    if (!found) this.put(parent, { kind: 'folder', names: [] });
    this.nodes.get(this.key(parent)).names.push(posix.basename(path));
    this.nodes.set(this.key(path), node);
  }
  get(path) { return this.nodes.get(this.key(path)); }
  list(folder) { return this.get(folder)?.names ?? []; }
  /** Follows every symlink. */
  real(path) {
    let done = '/';
    for (const part of path.split('/').filter(Boolean)) {
      done = posix.join(done, part);
      const node = this.get(done);
      if (node?.kind === 'link') done = this.real(node.target);
    }
    return done;
  }
}

function resolve(disk, importer, source) {
  if (!/^(\.\.?\/|\+)/.test(source)) fail('not-a-file-source');
  const fromRoot = source.startsWith('+');
  const parts = source.slice(fromRoot ? (source[1] === '/' ? 2 : 1) : 0).split('/');
  if (parts.some((p) => !/^[A-Za-z0-9_.-]+$/.test(p) || (fromRoot && /^\.\.?$/.test(p)))) fail('path-syntax');

  const manifestsIn = (folder) => MANIFESTS.filter((m) => disk.list(folder).includes(m));
  let root = posix.dirname(importer);
  while (root !== '/' && !manifestsIn(root).length) root = posix.dirname(root);
  const governed = manifestsIn(root).length > 0;
  if (manifestsIn(root).length > 1) fail('ambiguous-manifest');
  if (fromRoot && !governed) fail('no-package');

  let path = posix.join(fromRoot ? root : posix.dirname(importer), ...parts);
  if (!posix.extname(path)) path += '.atto';
  const inside = (target) => {
    if (!governed) return;
    if (!target.startsWith(`${root}/`)) fail('leaves-package');
    for (let f = posix.dirname(target); f !== root; f = posix.dirname(f)) if (manifestsIn(f).length) fail('enters-package');
  };
  inside(path);

  // Exact spelling, one component at a time, without trusting the disk's lookup.
  let folder = '/';
  for (const name of path.split('/').filter(Boolean)) {
    const names = disk.list(disk.real(folder));
    if (!names.includes(name)) fail(names.some((n) => n.toLowerCase() === name.toLowerCase()) ? 'letter-case' : 'not-found');
    folder = posix.join(folder, name);
  }
  const target = disk.real(path);
  inside(target);
  if (disk.get(target)?.kind !== 'file') fail('not-a-file');
  return target;
}

const at = (path) => posix.join(ROOT, path);
function run(c, foldCase) {
  const manifest = c.manifest === undefined ? registry.defaultManifest : c.manifest;
  const files = [...registry.files, ...(manifest ? [manifest] : []), ...(c.add ?? [])].map(at);
  const links = Object.fromEntries(Object.entries(c.symlinks ?? {}).map(([k, v]) => [at(k), at(v)]));
  try { return posix.relative(ROOT, resolve(new Disk(files, links, foldCase), at(registry.importer), c.source)); }
  catch (e) { if (e.code) return { error: e.code }; throw e; }
}

for (const c of registry.cases) {
  test(`import path: ${c.id}`, () => {
    const expected = c.resolvesTo ?? { error: c.error };
    assert.deepEqual(run(c, false), expected, 'case-sensitive disk');
    assert.deepEqual(run(c, true), expected, 'case-insensitive disk');
  });
}

/** Every case sits in two different namespaces, so only visibility and the package decide. */
function importAcross({ target, visibility }) {
  if (target.otherPackage) return { error: 'enters-package' };
  return visibility === 'pub' || visibility === 'pub[pkg]' ? { allowed: true } : { error: 'not-visible' };
}

for (const c of registry.namespaceCases) {
  test(`file import across namespaces: ${c.id}`, () => {
    if (!c.target.otherPackage) assert.notDeepEqual(c.importer, c.target, 'must cross a namespace');
    assert.deepEqual(importAcross(c), c.allowed ? { allowed: true } : { error: c.error });
  });
}

test('import path registry is well formed', () => {
  assert.equal(new Set(registry.cases.map((c) => c.id)).size, registry.cases.length);
  for (const c of registry.cases) assert.ok((c.resolvesTo === undefined) !== (c.error === undefined), c.id);
  assert.equal(registry.contract, 'language/import-path-resolution-v1.md');
  assert.equal(registry.status, 'target-not-backend-proof');
});

test('import path spec keeps its load-bearing rules', () => {
  for (const text of ['Every component must equal its directory entry', '`..` folds as text',
    'MUST NOT enter a nested package', 'An import that is never used is still resolved',
    'A local declaration outranks an unaliased import', 'a namespace never limits a file import',
    'Naming a file does not widen what it shows', 'It is not compiler evidence.']) assert.ok(spec.includes(text), text);
});
