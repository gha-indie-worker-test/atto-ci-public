// Source, publication and execution checks for the immutable collection examples.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkInvalidLines, checkRuns, pinned } from './promoted-preview-checks.mjs';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const names = [
  'immutable-vector-const',
  'immutable-vector-updates',
  'immutable-vector-rebinding',
  'immutable-list',
  'immutable-map-set',
  'immutable-collection-pipelines'
];
const expected = {
  'immutable-vector-const': [
    'const Vector<int> empty = [];',
    'const Vector<int> primes = [2, 3, 5, 7];',
    'INVALID: const Vector<int> unknown',
  ],
  'immutable-vector-updates': [
    'val Vector<int> extended = base.appended(30);',
    'val Vector<int> revised = extended.updated(0, 99);',
    'return base[0] + extended[2] + revised[0];',
    'INVALID: base[0] = 42;',
  ],
  'immutable-vector-rebinding': [
    'const Vector<int> seed = [1, 2];',
    'val Vector<int> next = seed.appended(3);',
    'let Vector<int> current = next;',
    'set current <- current.updated(0, 9);',
    'INVALID: val mut Vector<int>',
  ],
  'immutable-list': [
    'val List<int> original = [2, 3];',
    'val List<int> prefixed = original.prepended(1);',
    'val List<int> empty = [];',
    'INVALID: val ambiguous = [];',
  ],
  'immutable-map-set': [
    'val Map<string, int> scores = {"Ada" => 10, "Lin" => 20};',
    'val Map<string, int> adjusted = scores.updated("Ada", 15);',
    'val Set<int> plus_one = visited.inserted(5);',
    'scores.get("Ada").unwrap() + adjusted.get("Ada").unwrap()',
    'expanded.get("Sam").unwrap() + visited.len() + plus_one.len()',
    'INVALID: scores["Ada"] = 15;',
  ],
  'immutable-collection-pipelines': [
    'source.map(|x| -> x * 2)',
    'doubled.filter(|x| -> x > 4)',
    'large.reduce(0, |acc, value| -> acc + value)',
    'INVALID: source.map(x -> x + 1);',
  ],
};

test('six immutable-collection examples teach exact const, ownership and functional semantics', async t => {
  for (const name of names) await t.test(name, async () => {
    const source = await read('examples/preview/' + name + '.atto');
    assert.match(source, /pub fnc main\(\): int \{/);
    assert.ok(source.includes('// INVALID:'), name + ': requires explicit negative examples');
    assert.ok(new TextEncoder().encode(source).length < 4096, name + ': keep editor share-size budget');
    for (const token of expected[name])
      assert.ok(source.includes(token), name + ': missing semantic case: ' + token);
    assert.doesNotMatch(source, /^\s*val mut Vector</m,
      name + ': invalid qualifier may appear only as a commented negative');
    assert.doesNotMatch(source, /^\s*[^/\n]+\[\d+\] = /m,
      name + ': immutable element write must not appear as valid code');
  });
});

test('immutable examples appear exactly once in guarded picker, profile, and release allowlist', async () => {
  const [html, app, profile, release, catalog, ledger] = await Promise.all([
    read('index.html'), read('src/app.js'),
    read('example-backend-profile.json').then(JSON.parse),
    read('../.github/scripts/package-playground.mjs'),
    read('tests/example-catalog.test.mjs'), read('docs/EXAMPLE_BACKEND_PARITY.md')
  ]);
  const registered = JSON.parse(app.match(/const PREVIEW_EXAMPLES = new Set\((\[[^\n]+\])\)/)[1]);
  const runnable = JSON.parse(app.match(/const EXECUTABLE_PREVIEWS = new Set\((\[[^\n]+\])\)/)[1]);
  const inventory = JSON.parse(catalog.match(/const previews = (\[[^\n]+\]);/)[1]);
  assert.match(html, /Language previews — syntax only \(compiler diagnostics\)/);
  assert.match(app, /const verifiedExample = EXECUTABLE_PREVIEWS\.has\(linkedExample\)/);
  for (const name of names) {
    const id = 'preview/' + name;
    assert.equal(html.split('value="' + id + '"').length - 1, 1, name + ' menu');
    assert.equal(registered.filter(x => x === id).length, 1, name + ' loader');
    assert.equal(inventory.filter(x => x === name).length, 1, name + ' catalog');
    assert.equal(release.split("'examples/preview/" + name + ".atto'").length - 1, 1,
      name + ' release allowlist');
    assert.equal(profile.preview.filter(x => x.name === name).length, 1, name + ' profile');
    assert.ok(runnable.includes(id), name + ' runs from a link');
  }
  const total = profile.preview.length;
  const executable = profile.preview.filter(x => x.expect === 'exec').map(x => 'preview/' + x.name);
  assert.deepEqual([...runnable].sort(), executable.sort(), 'no unverified runnable gallery promotion');
  assert.ok(ledger.includes(executable.length + ' of ' + total + ' `examples/preview/*.atto`'));
  assert.ok(ledger.includes('other ' + (total - executable.length) + ' `examples/preview/*.atto`'));
});

test('private source tests are denied by audited public publication surface', async () => {
  const [audit, packageJs] = await Promise.all([
    read('../.github/scripts/audit-live-playground.mjs'),
    read('../.github/scripts/package-playground.mjs'),
  ]);
  assert.ok(audit.includes("'/play/tests/immutable-collection-gallery.test.mjs'"));
  assert.ok(!packageJs.includes("'tests/immutable-collection-gallery.test.mjs'"));
});


test('all six immutable collection examples run, and refuse their documented invalid lines', async t => {
  const invalid = { 'immutable-vector-const': 4, 'immutable-vector-updates': 3, 'immutable-vector-rebinding': 4,
    'immutable-list': 3, 'immutable-map-set': 2, 'immutable-collection-pipelines': 1 };
  for (const name of names) await t.test(name, async () => {
    checkInvalidLines(name, await checkRuns(name), invalid[name]);
    assert.ok(pinned.compile('pub fnc main(): int { return 42; }').ok, 'the compiler still works after refusals');
  });
});
