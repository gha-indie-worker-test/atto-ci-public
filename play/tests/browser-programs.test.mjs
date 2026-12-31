import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createCompiler } from '../src/compiler.js';
import { executeProgram } from './program-harness.mjs';
import { ASSETS } from '../../.github/scripts/package-playground.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const cases = JSON.parse(await read('tests/program-cases.json'));
const compiler = await createCompiler(await readFile(new URL('public/atto_compiler.wasm', root)));

test('program picker, deployment and expected results agree', async () => {
  const app = await read('src/app.js');
  const html = await read('index.html');
  assert.ok(Object.keys(cases).length >= 44, 'programs must not disappear silently');
  assert.deepEqual((await readdir(new URL('examples/programs/', root))).sort(),
    Object.keys(cases).map(key => key.slice('programs/'.length) + '.atto').sort());
  assert.deepEqual(JSON.parse(app.match(/const PROGRAMS = new Set\((.*)\);/)[1]), Object.keys(cases));
  const group = html.match(/<optgroup label="Algorithms &amp; programs — executable in browser">([\s\S]*?)<\/optgroup>/)[1];
  const options = [...group.matchAll(/<option value="([^"]+)">([^<]+)</g)];
  assert.deepEqual(options.map(option => option[1]), Object.keys(cases));
  for (const [, key, label] of options) {
    assert.ok(ASSETS.includes('examples/' + key + '.atto'), key);
    assert.equal((await read('examples/' + key + '.atto')).split('\n')[2], '// ' + label, key);
  }
});

for (const [key, expected] of Object.entries(cases)) {
  test(key + ' runs, accepts the suggested edit and recovers from an error', async () => {
    const source = await read('examples/' + key + '.atto');
    const hint = source.split('\n')[1]
      .match(/^\/\/ Expect (-?\d+)\. Try replacing `([^`]+)` with `([^`]+)` to get (-?\d+)\.$/);
    assert.ok(hint, key);
    const [, initial, from, to, alternative] = hint;
    assert.equal(initial, expected.return);
    assert.equal(alternative, expected.edited.return);
    assert.notEqual(initial, alternative);
    // The learner edits code, so the text must occur exactly once outside comments.
    const comments = source.split('\n').findIndex(line => !line.startsWith('//'));
    const head = source.split('\n').slice(0, comments).join('\n');
    const body = source.slice(head.length);
    assert.equal(body.split(from).length, 2, key + ' needs a unique edit');
    const changed = head + body.replace(from, () => to);
    for (const compile of [s => compiler.compile(s), s => compiler.compileProject([['main.atto', s]], 0)]) {
      const original = compile(source);
      assert.ok(original.ok, JSON.stringify(original.diagnostics));
      assert.deepEqual(await executeProgram(original.wasm), { return: expected.return, stdout: expected.stdout });
      const invalid = compile(source.replace('fnc main()', 'fnc main(???'));
      assert.equal(invalid.ok, false);
      assert.equal(Object.hasOwn(invalid, 'wasm'), false);
      const edited = compile(changed);
      assert.ok(edited.ok, JSON.stringify(edited.diagnostics));
      assert.deepEqual(await executeProgram(edited.wasm), expected.edited);
    }
  });
}
