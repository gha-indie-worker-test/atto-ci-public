// Host-only reference model of the dependency folder; not compiler evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const registry = JSON.parse(read('conformance/dependency-folder-v1.json'));
const spec = read('language/dependency-folder-v1.md');

const PART = '[a-z0-9][a-z0-9_-]{0,63}';
const LEVEL = `(${PART}|'${PART}(?:\\.${PART})+')`;
const NAME = new RegExp(`^@${LEVEL}\\.${LEVEL}\\.${LEVEL}$`);
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function linkPath({ name, version, source }, treeSha256) {
  const levels = NAME.exec(name)?.slice(1);
  if (!levels || (source === 'zed' && name.includes("'"))) return { error: 'E_PACKAGE_MANIFEST' };
  if (!VERSION.test(version)) return { error: 'E_PACKAGE_LOCK' };
  const folder = source === 'zed' ? version : `${version}+${treeSha256.slice(0, 12)}`;
  return { path: [...levels.map((level) => level.replaceAll("'", '')), folder].join('/') };
}

/** Links map a path to the tree digest of the files behind it. */
function readPackage({ locked, links, environment }) {
  if (locked === null) return 'E_PACKAGE_UNDECLARED';
  const wanted = linkPath({ name: '@acme.net.http', version: '1.4.2', source: 'zed' }, registry.treeSha256);
  if (locked !== `deps:${wanted.path}`) return 'E_PACKAGE_LOCK';
  const found = (environment ?? links)[wanted.path];
  if (!found) return 'E_PACKAGE_MISSING';
  return found === registry.treeSha256 ? 'found' : 'E_PACKAGE_DIGEST';
}

for (const c of registry.paths) {
  test(`dependency folder path: ${c.id}`, () =>
    assert.deepEqual(linkPath(c, registry.treeSha256), c.error ? { error: c.error } : { path: c.path }));
}
for (const c of registry.reads) {
  test(`dependency folder read: ${c.id}`, () => assert.equal(readPackage(c), c.expect));
}

test('dependency folder registry and spec agree', () => {
  assert.equal(registry.contract, 'language/dependency-folder-v1.md');
  assert.equal(registry.status, 'target-not-backend-proof');
  for (const text of ['The folder is never searched.', 'The compiler does not look in `~/.atto/deps`',
    'A compiler never downloads and never writes here', 'NOT_EXECUTED']) assert.ok(spec.includes(text), text);
});
