// Catalog checks plus execution of every negated conditional form and of guard.
// These checks certify the published pinned Rust/Wasm artifact only, not
// new compiler capabilities, cross-backend parity or production deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler} from '../src/compiler.js';
import {checkRuns} from './promoted-preview-checks.mjs';
import {tokenizeAtto} from '../src/syntax-highlight.js';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('ifnot/unless/guard preview is registered once and runs', async () => {
  const [source, html, app, release, catalog] = await Promise.all([
    read('examples/preview/ifnot-unless-guard.atto'),
    read('index.html'),
    read('src/app.js'),
    read('../.github/scripts/package-playground.mjs'),
    read('tests/example-catalog.test.mjs')
  ]);
  for (const fragment of [
    'ifnot ready do',
    'unless authorized do',
    'ifnot value >= 0 {',
    'unless value < 100 {',
    'guard value > 0 {',
    'return -50;',
    'ifnot ready then 1 else 2 fi',
    'unless authorized then 3 else 4 fi',
    'INVALID: guard ready',
    'pub fnc main(): int'
  ]) assert.ok(source.includes(fragment), 'Missing source form: ' + fragment);

  await checkRuns('ifnot-unless-guard');
  const availableLine = app.split('\n').find(line => line.startsWith('const PREVIEW_EXAMPLES ='));
  const available = JSON.parse(availableLine.slice(availableLine.indexOf('['), availableLine.indexOf(']') + 1));
  assert.equal(available.filter(name => name === 'preview/ifnot-unless-guard').length, 1);
  assert.equal(html.split('value="preview/ifnot-unless-guard"').length - 1, 1);
  assert.equal(release.split("'examples/preview/ifnot-unless-guard.atto'").length - 1, 1);
  assert.ok(catalog.includes('"ifnot-unless-guard"'));

  const tokens = tokenizeAtto(source);
  assert.equal(tokens.map(token => token.text).join(''), source);
  for (const word of ['ifnot','unless','guard'])
    assert.ok(tokens.some(token => token.text === word && token.kind === 'keyword'), word);
});


test('every negated conditional form takes the right arm in the pinned compiler', async t => {
  const compiler = await createCompiler(await readFile(new URL('../public/atto_compiler.wasm', import.meta.url)));
  const run = body => {
    const result = compiler.compile('pub fnc main(): int { ' + body + ' }');
    assert.ok(result.ok, body + JSON.stringify(result.diagnostics));
    const guest = new WebAssembly.Module(result.wasm);
    assert.deepEqual(WebAssembly.Module.imports(guest), [], 'no ambient host capabilities');
    return new WebAssembly.Instance(guest, {}).exports.main();
  };
  for (const head of ['ifnot', 'unless']) await t.test(head, () => {
    for (const [condition, expected] of [['false', 7n], ['true', 42n]]) for (const body of [
      `${head} ${condition} do return 7; fi return 42;`,
      `do ${head} ${condition} then return 7; fi return 42;`,
      `${head} ${condition} { return 7; } return 42;`,
      `return ${head} ${condition} then 7 else 42 fi;`
    ]) assert.equal(run(body), expected, body);
  });
  for (const [body, code] of [
    ['val int n = ifnot true then 1 fi; return n;', 'E_VALUE_ARM'],
    ['unless 5 do return 1; fi return 0;', 'E_TYPE'],
    ['guard true { stdio.println("bad"); } return 0;', 'E_GUARD'],
    ['guard true { return 0; } else { return 1; } return 2;', 'E_GUARD_ELSE_NOT_REQUIRED']
  ]) {
    const refused = compiler.compile('pub fnc main(): int { ' + body + ' }');
    assert.equal(refused.ok, false, body);
    assert.equal(Object.hasOwn(refused, 'wasm'), false, body);
    assert.equal(refused.diagnostics[0].message.split(':')[0], code, body);
  }
  assert.equal(run('return 42;'), 42n, 'the compiler still works after refusals');
});

test('else-free guard runs both the success and early-return paths in actual pinned guest Wasm', async t => {
  const [bytes, receipt] = await Promise.all([
    readFile(new URL('../public/atto_compiler.wasm', import.meta.url)),
    read('public/atto_compiler.receipt.json').then(JSON.parse)
  ]);
  assert.equal(bytes.length, receipt.compiler_bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), receipt.compiler_sha256);
  const compiler = await createCompiler(bytes);
  for (const [predicate, expected] of [['true',42n],['false',7n]]) {
    await t.test('guard ' + predicate, () => {
      const src = 'pub fnc main(): int { guard ' + predicate + ' { return 7; } return 42; }';
      const result = compiler.compile(src);
      assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
      assert.ok(WebAssembly.validate(result.wasm));
      const guest = new WebAssembly.Module(result.wasm);
      assert.deepEqual(WebAssembly.Module.imports(guest), [], 'no ambient host capabilities');
      const instance = new WebAssembly.Instance(guest, {});
      assert.equal(instance.exports.main(), expected);
      assert.equal(compiler.compile(src).ok, true, 'repeat guard compile failed');
    });
  }
});
