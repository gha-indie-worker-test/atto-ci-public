import test from 'node:test';
import { createCompiler } from '../src/compiler.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const names = [
  'with-refined-integers',
  'with-refined-strings',
  'where-generic-future',
  'where-type-bounds'
];

test('refinement guests and proposed where bounds have distinct support levels', async () => {
  const [html, app, profile, packager] = await Promise.all([
    read('index.html'),
    read('src/app.js'),
    read('example-backend-profile.json').then(JSON.parse),
    read('../.github/scripts/package-playground.mjs')
  ]);
  const previewSet = JSON.parse(app.match(/const PREVIEW_EXAMPLES = new Set\((\[[^\n]+\])\)/)[1]);
  const execSet = JSON.parse(app.match(/const EXECUTABLE_PREVIEWS = new Set\((\[[^\n]+\])\)/)[1]);
  for (const name of names) {
    assert.match(html, new RegExp('<option value="preview/' + name + '">'));
    assert.ok(previewSet.includes('preview/' + name), name + ': missing from guarded catalog');
    assert.ok(packager.includes("'examples/preview/" + name + ".atto'"), name + ': not packaged');
    const source = await read('examples/preview/' + name + '.atto');
    const executable = name.startsWith('with-refined-');
    assert.equal(execSet.includes('preview/' + name), executable);
    assert.deepEqual(profile.preview.find(x => x.name === name), executable
      ? { name, expect: 'exec', return: name.endsWith('integers') ? '42' : '0', stdout: '' }
      : { name, expect: 'preview-only' });
    if (executable) {
      assert.match(source, /LANGUAGE PREVIEW — compiles and runs/);
    } else {
      assert.match(source, /(?:SYNTAX|DESIGN) PREVIEW/);
      assert.match(source, /NOT (?:supported|browser-lowered|an executable example)/);
    }
  }
});

test('with is scoped, where is a static trait/type bound', async () => {
  const withSource = await read('examples/preview/with-scoped-deadlines.atto');
  const generic = await read('examples/preview/where-generic-future.atto');
  const type = await read('examples/preview/where-type-bounds.atto');
  assert.match(withSource, /using span\(/);
  assert.match(withSource, /with timeout\(2000\)/);
  assert.match(withSource, /with timeout\(100\)/);
  assert.match(generic, /where F: HasFuture<T>/);
  assert.match(generic, /return await operation/);
  assert.match(type, /where T: Printable/);
  assert.match(type, /where T: Sendable/);
  assert.match(type, /implements Trait/);
});


const compiler = await createCompiler(await readFile(new URL('../public/atto_compiler.wasm', import.meta.url)));
const modes = [
  source => compiler.compile(source),
  source => compiler.compileProject([['main.atto', source]])
];

function guest(result) {
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  const module = new WebAssembly.Module(result.wasm);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  return new WebAssembly.Instance(module).exports;
}

test('digit conversions distinguish a missing proof from a failed runtime check', async () => {
  const source = await read('examples/preview/with-refined-integers.atto');
  for (const compile of modes) {
    for (const [edit, code] of [
      [source.replace('read(2) as Digit', 'read(2)'), 'E_REFINEMENT_BINDING'],
      [source.replace('tens = 4', 'tens = 10'), 'E_REFINEMENT_BINDING'],
      [source.replace('self <= 9', 'self < 0'), 'E_REFINEMENT_EMPTY']
    ]) {
      const result = compile(edit);
      assert.equal(result.ok, false);
      assert.equal('wasm' in result, false);
      assert.ok(result.diagnostics[0].message.startsWith(code + ':'));
    }
    for (const n of [-1, 0, 2, 9, 10]) {
      const instance = guest(compile(source.replace('read(2)', 'read(' + n + ')')));
      if (n < 0 || n > 9) {
        assert.throws(() => instance.main(), WebAssembly.RuntimeError);
        assert.equal(instance.panic_code.value, 7);
      } else {
        assert.equal(instance.main(), BigInt(40 + n));
      }
    }
  }
});

test('Zorde checks complete UTF-8, scalar count and ASCII policy in both editors', async () => {
  const source = await read('examples/preview/with-refined-strings.atto');
  assert.ok(source.includes('denote type Z = string with length < 4 and length > 1;'));
  const prefix = source.slice(0, source.indexOf('pub fnc main()'));
  const encode = text => [...new TextEncoder().encode(text)];
  for (const [bytes, policy, expected] of [
    [encode('é😀'), 0, 0], [encode('é😀'), 1, 7],
    [encode('e\u0301'), 0, 0], [encode('é'), 0, 5],
    [encode('AbZ'), 1, 0], [encode('A0'), 1, 7],
    [encode('four'), 0, 6], [[], 0, 5], [[0, 0], 0, 0],
    [[0xc0, 0x80], 0, 4], [[0xed, 0xa0, 0x80], 0, 4],
    [[0xf4, 0x90, 0x80, 0x80], 0, 4], [[0x41, 0xc2], 0, 4],
    [encode('123456789'), 0, 3]
  ]) {
    const packed = bytes.slice(0, 8).map((b, i) => '(' + b + ' <<< ' + i * 8 + ')').join(' + ') || '0';
    const program = prefix + 'pub fnc main(): int { return validate(' + packed + ', ' + bytes.length + ', ' + policy + '); }';
    for (const compile of modes) {
      assert.equal(guest(compile(program)).main(), BigInt(expected), JSON.stringify(bytes));
    }
  }
});
