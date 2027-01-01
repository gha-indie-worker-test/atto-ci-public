import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCompiler} from '../src/compiler.js';
import {guestImports} from '../src/guest.js';
import {tokenizeAtto} from '../src/syntax-highlight.js';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
test('conditional return example requires an exact pinned guest execution oracle', async () => {
  const [source, html, app, profile, release] = await Promise.all([
    read('examples/preview/conditional-return.atto'), read('index.html'),
    read('src/app.js'), read('example-backend-profile.json').then(JSON.parse),
    read('../.github/scripts/package-playground.mjs')
  ]);
  assert.match(source, /^\/\/ LANGUAGE PREVIEW — compiles and runs in this browser playground\./);
  assert.match(source, /Conditional returns — exact browser guest oracle/);
  assert.deepEqual(profile.preview.find(x => x.name === 'conditional-return'),
    {name:'conditional-return', expect:'exec', return:'42', stdout:"42\n0\n42\n-1\n0\n0\ntrue\n"});
  assert.equal(html.split('value="preview/conditional-return"').length - 1, 1);
  assert.ok(html.split('Language showcase — executable in browser')[1]
    .split('</optgroup>')[0].includes('value="preview/conditional-return"'));
  for (const name of ['PREVIEW_EXAMPLES', 'EXECUTABLE_PREVIEWS']) {
    const line = app.split('\n').find(x => x.startsWith('const ' + name + ' = new Set('));
    assert.ok(line, name);
    assert.equal(line.split('"preview/conditional-return"').length - 1, 1, name);
  }
  assert.equal(release.split("'examples/preview/conditional-return.atto'").length - 1, 1);
  const tokens = tokenizeAtto(source);
  assert.equal(tokens.map(t => t.text).join(''), source);
  for (const marker of ['^?', 'return?', '^?=', 'return?='])
    assert.ok(tokens.some(t => t.text === marker && t.kind === 'operator-accent'), marker);
});

test('longest marker recognition preserves source and does not split identifiers or literals', () => {
  const source = '^? x; return? x; ^?=0 x; return?=[1,42] x; return ? x; ^ ? x; myreturn? x; // ^?=\n"return?="';
  const tokens = tokenizeAtto(source);
  assert.equal(tokens.map(t => t.text).join(''), source);
  assert.deepEqual(tokens.filter(t => ['^?', 'return?', '^?=', 'return?='].includes(t.text))
    .map(t => t.text), ['^?', 'return?', '^?=', 'return?=']);
  assert.ok(tokens.some(t => t.text === 'myreturn'));
});

// Qualify semantics independently of the gallery admission gate. Emission alone
// is not execution evidence; the full preview must also match its exact output.
test('conditional-return scalar cases execute exact return oracles', async t => {
  const bytes = await readFile(new URL('../public/atto_compiler.wasm', import.meta.url));
  const compiler = await createCompiler(bytes);
  for (const [statement, expected] of [
    ['^? 42;', 42n], ['return? 42;', 42n],
    ['^? 0;', -1n], ['return? 0;', -1n],
    ['^?=0 0;', 0n], ['return?=0 0;', 0n],
    ['^?=42 7;', -1n], ['return?=42 7;', -1n],
    ['^?=[1,42] 42;', 42n], ['return?=[1,42] 42;', 42n],
    ['^?=[1,42] 7;', -1n], ['return?=[1,42] 7;', -1n]
  ]) await t.test(statement, async () => {
    const source = 'pub fnc main(): int { ' + statement + ' return -1; }';
    const result = compiler.compile(source);
    assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
    assert.ok(WebAssembly.validate(result.wasm));
    assert.deepEqual(compiler.compile(source).wasm, result.wasm);
    const module = await WebAssembly.compile(result.wasm);
    assert.deepEqual(WebAssembly.Module.imports(module), [], 'scalar fixture should require no host imports');
    const instance = await WebAssembly.instantiate(module, {});
    assert.equal(instance.exports.main(), expected);
    if (instance.exports.panic_code) assert.equal(instance.exports.panic_code.value, 0);
  });
  for (const statement of ['^?=[] 42;', 'return?=[true] 42;', '^ ? 42;']) await t.test('reject '+statement, () => {
    const result = compiler.compile('pub fnc main(): int { ' + statement + ' return -1; }');
    assert.equal(result.ok, false);
    assert.equal(Object.hasOwn(result, 'wasm'), false);
    assert.ok(result.diagnostics?.[0]?.line >= 1 && result.diagnostics[0].column >= 1);
  });
});

test('complete conditional-return gallery executes exact tagged and scalar oracles', async () => {
  const source = await read('examples/preview/conditional-return.atto');
  const bytes = await readFile(new URL('../public/atto_compiler.wasm', import.meta.url));
  const compiler = await createCompiler(bytes);
  const compiled = compiler.compile(source);
  assert.equal(compiled.ok, true, JSON.stringify(compiled.diagnostics));
  assert.ok(WebAssembly.validate(compiled.wasm));
  assert.deepEqual(compiler.compile(source).wasm, compiled.wasm);
  const module = await WebAssembly.compile(compiled.wasm);
  const output = {text:'',truncated:false};
  const {imports,bind} = guestImports(module,output);
  const instance = await WebAssembly.instantiate(module,imports);
  bind(instance);
  assert.equal(instance.exports.main(),42n);
  assert.equal(output.text,'42\n0\n42\n-1\n0\n0\ntrue\n');
  assert.equal(output.truncated,false);
  if(instance.exports.panic_code)assert.equal(instance.exports.panic_code.value,0);
});
