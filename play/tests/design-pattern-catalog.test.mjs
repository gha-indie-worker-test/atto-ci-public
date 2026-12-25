import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

test('design-pattern guide tracks the canonical catalog and intended oracles', async () => {
  const catalog = JSON.parse(await read('pattern-catalog.json'));
  const guide = await read('docs/DESIGN_PATTERNS.md');
  const entries = catalog.groups.flatMap(group => group.patterns);
  assert.deepEqual(
    [...guide.matchAll(/\]\(\.\.\/examples\/patterns\/([a-z0-9-]+)\.atto\)/g)].map(match => match[1]),
    entries.map(entry => entry.id),
  );
  for (const group of catalog.groups) {
    assert.ok(guide.includes('## ' + group.label + '\n'), group.label);
    for (const entry of group.patterns) {
      const row = '- [' + entry.title + '](../examples/patterns/' + entry.id + '.atto) — ' + entry.description
        + ' Intended return: `' + entry.expected + '`; stdout: `' + JSON.stringify(entry.stdout) + '`.';
      assert.ok(guide.split('\n').includes(row), entry.id);
    }
  }
  assert.match(guide, /\*\*Unverified\*\*/);
  assert.match(guide, /autorun allowlist/);
});
