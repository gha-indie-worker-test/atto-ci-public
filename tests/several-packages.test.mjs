// Host-only reference model of folder ownership; not compiler evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const registry = JSON.parse(read('conformance/several-packages-v1.json'));
const spec = read('language/several-packages-in-one-folder-v1.md');
const LIBRARY = '.atto.pkg.toml';
const fail = (code) => { throw Object.assign(new Error(code), { code }); };
const within = (path, root) => path === root || path.startsWith(`${root}/`);

/** Checks the folder and returns a function from file to the manifest that owns it. */
function folder(manifests) {
  const found = Object.entries(manifests);
  if ('.atto.toml' in manifests && '.atto.app.toml' in manifests) fail('E_FOLDER_KIND');
  const names = found.map(([, m]) => m.name);
  if (new Set(names).size < names.length || new Set(names.map((n) => n.split('.').slice(0, 2).join('.'))).size > 1) fail('E_FOLDER_NAMES');
  if (found.length === 1) return () => found[0][0];
  if (found.some(([kind, m]) => kind !== LIBRARY && !m.roots)) fail('E_FOLDER_ROOTS');
  const roots = found.flatMap(([kind, m]) => (m.roots ?? []).map((root) => ({ kind, root })));
  if (roots.some((a) => roots.some((b) => a.kind !== b.kind && within(a.root, b.root)))) fail('E_FOLDER_ROOTS');
  const rest = manifests[LIBRARY] && !manifests[LIBRARY].roots ? LIBRARY : null;
  return (file) => roots.find(({ root }) => within(file, root))?.kind ?? rest;
}

for (const c of registry.cases) {
  test(`folder: ${c.id}`, () => {
    if (c.error) return assert.throws(() => folder(c.manifests), { code: c.error });
    const owner = folder(c.manifests);
    for (const [file, kind] of Object.entries(c.owners)) assert.equal(owner(file), kind, file);
  });
}

test('the document lists every code and manifest in the cases', () => {
  assert.equal(new Set(registry.cases.map((c) => c.id)).size, registry.cases.length);
  for (const c of registry.cases) {
    if (c.error) assert.ok(spec.includes(`\`${c.error}\``), c.error);
    for (const kind of Object.keys(c.manifests)) assert.ok(spec.includes(`\`${kind}\``), kind);
  }
  assert.match(spec, /\*\*Status: TARGET/);
});
