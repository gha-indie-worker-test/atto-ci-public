import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCompiler } from '../src/compiler.js';
import { guestImports } from '../src/guest.js';
import { ASSETS } from '../../.github/scripts/package-playground.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const labs = JSON.parse(await read('tests/lab-cases.json'));
const catalog = JSON.parse(await read('pattern-catalog.json'));
const patterns = new Map(catalog.groups.flatMap(group => group.patterns.map(p => ['patterns/' + p.id, p])));
const repairs = catalog.browser_repairs.map(id => 'patterns/' + id);
const compiler = await createCompiler(await readFile(new URL('public/atto_compiler.wasm', root)));

test('picker, deployment and browser cases agree', async () => {
  const app = await read('src/app.js');
  const html = await read('index.html');
  assert.deepEqual((await readdir(new URL('examples/labs/', root))).sort(),
    Object.keys(labs).map(key => key.slice(5) + '.atto').sort());
  assert.equal(new Set(repairs).size, 20);
  assert.equal(Object.keys(labs).length, 39);
  for (const key of catalog.browser_repairs) assert.ok(catalog.requalification.structured_rejections.includes(key));
  assert.deepEqual(JSON.parse(app.match(/const LABS = new Set\((.*)\);/)[1]), Object.keys(labs));
  assert.ok(app.includes('LABS.has(selector.value) || PROGRAMS.has(selector.value) || PATTERN_EXAMPLES.has(selector.value)'));
  for (const key of [...Object.keys(labs), ...patterns.keys()]) {
    assert.equal(html.split('value="' + key + '"').length, 2, key);
    assert.ok(ASSETS.includes('examples/' + key + '.atto'), key);
  }
});

async function execute(bytes, expected, stdout = '') {
  const module = await WebAssembly.compile(bytes);
  const output = { text: '', truncated: false };
  const { imports, bind } = guestImports(module, output);
  const instance = await WebAssembly.instantiate(module, imports);
  bind(instance);
  assert.equal(instance.exports.main(), BigInt(expected));
  assert.equal(output.text, stdout);
  assert.equal(output.truncated, false);
}

for (const key of [...Object.keys(labs), ...patterns.keys()]) {
  test(key + ' executes as a file and a project', async t => {
    const path = 'examples/' + key + '.atto';
    const source = await read(path);
    const expected = labs[key] ?? patterns.get(key).expected;
    const stdout = patterns.get(key)?.stdout ?? '';
    // The edit may change what the program prints as well as its result.
    const editedStdout = patterns.get(key)?.exercise.stdout ?? stdout;
    // Execute the input change shown to the learner. Never edit a comment
    // or replace a second occurrence silently.
    const hint = source.match(/^\/\/ Expect (-?\d+)\. Try replacing `([^`]+)` with `([^`]+)` to get (-?\d+)\.$/m);
    assert.ok(hint, key);
    const [, initial, from, to, alternative] = hint;
    assert.equal(Number(initial), expected);
    assert.notEqual(Number(alternative), expected);
    if (patterns.has(key)) {
      const { stdout: _, ...exercise } = patterns.get(key).exercise;
      assert.deepEqual(exercise, {from, to, expected: Number(alternative)});
    }
    const code = source.replace(/\/\/[^\n]*/g, '');
    assert.equal(code.split(from).length, 2, key + ' needs a unique edit');
    const changed = source.split('\n').map(line => {
      const comment = line.indexOf('//');
      if (comment < 0) return line.replace(from, () => to);
      return line.slice(0, comment).replace(from, () => to) + line.slice(comment);
    }).join('\n');
    for (const compile of [s => compiler.compile(s), s => compiler.compileProject([['main.atto', s]], 0)]) {
      const invalid = compile(source.replace('fnc main()', 'fnc main(???'));
      assert.equal(invalid.ok, false);
      assert.equal(Object.hasOwn(invalid, 'wasm'), false);
      const result = compile(source);
      assert.ok(result.ok, JSON.stringify(result.diagnostics));
      await execute(result.wasm, expected, stdout);
      const edited = compile(changed);
      assert.ok(edited.ok, JSON.stringify(edited.diagnostics));
      assert.notDeepEqual(edited.wasm, result.wasm);
      await execute(edited.wasm, Number(alternative), editedStdout);
    }
    // Optional parity check with attoc built from the public receipt's source_head.
    if (process.env.ATTO_LAB_ATTOC) {
      const dir = await mkdtemp(join(tmpdir(), 'atto-lab-'));
      t.after(() => rm(dir, { recursive: true, force: true }));
      for (const [name, input, value, printed] of [['original', source, expected, stdout], ['edit', changed, Number(alternative), editedStdout]]) {
        const file = join(dir, name + '.atto');
        const output = join(dir, name + '.wasm');
        await writeFile(file, input);
        execFileSync(process.env.ATTO_LAB_ATTOC, [file, '-o', output], {timeout: 10000});
        const guest = await readFile(output);
        assert.deepEqual(guest, Buffer.from(compiler.compile(input).wasm), key + ' ' + name);
        await execute(guest, value, printed);
      }
    }
  });
}

// Verbatim vectors from atto-platform-conformance@62cd73798,
// contracts/atto-core-borrow-ranges-v1.json. Only the pure decisions are tested.
test('borrow lab evaluates all 64 platform range and loan-slot vectors', async () => {
  const cases = JSON.parse(await read('tests/borrow-range-cases.json'));
  assert.equal(cases.length, 64);
  const source = await read('examples/labs/borrow-ranges.atto');
  const prefix = source.slice(0, source.indexOf('pub fnc main()'));
  for (const [i, {id, fn, args, expected}] of cases.entries()) {
    assert.equal(id, 'CBR-' + String(i + 1).padStart(3, '0'));
    assert.ok(args.every(v => typeof v === 'boolean' || Number.isSafeInteger(v)));
    const program = prefix + 'pub fnc main(): int { return ' + fn + '(' +
      args.join(', ') + ') ? 1 : 0; }';
    for (const guest of [compiler.compile(program), compiler.compileProject([['main.atto', program]])]) {
      assert.ok(guest.ok, id + JSON.stringify(guest.diagnostics));
      await execute(guest.wasm, Number(expected));
    }
  }
});

// A valid edit changes the result. These invalid edits must instead produce a
// diagnostic, with no stale guest left over from the preceding compilation.
test('eight applied labs reject incorrect edits and recover in each editor', async () => {
  for (const [id, from, to, code] of [
    ['dispatch-window', 'Phase.Closed ->', 'Phase.Unknown ->', 'E_UNBOUND'],
    ['billable-blocks', 'int <- blocks', 'int < - blocks', 'E_UNSUPPORTED'],
    ['meter-readers', 'val display = borrow! meter', 'val display = borrow! mut meter', 'E_BORROW'],
    ['freight-volume', 'height: 5 };', 'height: false };', 'E_TYPE'],
    ['earliest-train', 'yield 25', 'yield false', 'E_TYPE'],
    ['sensor-offset', 'calibrate(19)', 'calibrate()', 'E_ARITY'],
    ['seat-allocation', 'guard start >= 1 && start <= 12', 'guard start', 'E_TYPE'],
    ['quote-sandbox', 'borrow! mut trial', 'borrow! trial', 'E_BORROW'],
  ]) {
    const source = await read('examples/labs/' + id + '.atto');
    assert.equal(source.split(from).length, 2, id);
    for (const compile of [s => compiler.compile(s), s => compiler.compileProject([['main.atto', s]], 0)]) {
      const invalid = compile(source.replace(from, to));
      assert.equal(invalid.ok, false, id);
      assert.equal(Object.hasOwn(invalid, 'wasm'), false, id);
      assert.equal(invalid.diagnostics[0].message.split(':')[0], code, id);
      const recovered = compile(source);
      assert.ok(recovered.ok, id);
      await execute(recovered.wasm, labs['labs/' + id]);
    }
  }
});

// The published ABI predates the explicit binding grammar. Run the additional
// cases with ATTO_EXPLICIT_CAPTURE_WASM pointing at a candidate Rust compiler.
test('Result guards distinguish existing values from new dotted captures', async t => {
  const dotted = await read('examples/preview/result-explicit-capture.atto');
  const pinned = await read('examples/preview/result-guard-guest.atto');
  assert.match(dotted, /on Err\.\(-> message\) when message == "bad"/);
  assert.match(dotted, /on Ok\.\(-> n\) -> \{ return n; \}/);
  const candidate = process.env.ATTO_EXPLICIT_CAPTURE_WASM
    ? await createCompiler(await readFile(process.env.ATTO_EXPLICIT_CAPTURE_WASM)) : null;
  if (!candidate) t.diagnostic('Dotted execution needs ATTO_EXPLICIT_CAPTURE_WASM');
  for (const project of [false, true]) {
    const compile = (c, s) => project ? c.compileProject([['main.atto', s]], 0) : c.compile(s);
    const rejected = compile(compiler, dotted);
    assert.equal(rejected.ok, false);
    assert.equal(Object.hasOwn(rejected, 'wasm'), false);
    assert.match(rejected.diagnostics[0].message, /^E_SYNTAX:/);
    if (candidate) {
      const unbound = compile(candidate, dotted.replaceAll('.(-> ', '.('));
      assert.equal(unbound.ok, false);
      assert.equal(Object.hasOwn(unbound, 'wasm'), false);
    }
    for (const [value, expected, stdout] of [
      ['Err("bad")', 42, 'bad\n'], ['Err("busy")', 1, ''], ['Ok(17)', 17, ''],
    ]) {
      for (const [c, source] of [[compiler, pinned], [candidate, dotted]]) {
        if (!c) continue;
        const result = compile(c, source.replace('return Err("bad");', 'return ' + value + ';'));
        assert.ok(result.ok, JSON.stringify(result.diagnostics));
        await execute(result.wasm, expected, stdout);
      }
    }
  }
});
