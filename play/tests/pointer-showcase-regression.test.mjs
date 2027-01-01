import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createCompiler } from '../src/compiler.js';
import { COMPILER_SHA256, COMPILER_BYTES } from '../src/compiler-pin.js';

test('bounded pointer showcase aliases execute and handle printing produces no guest', async () => {
  const source = await readFile(new URL('../examples/preview/pointers.atto', import.meta.url), 'utf8');
  const bytes = await readFile(new URL('../public/atto_compiler.wasm', import.meta.url));
  const receipt = JSON.parse(await readFile(new URL('../public/atto_compiler.receipt.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(await readFile(new URL('../../comparisons/parity-candidates.json', import.meta.url), 'utf8'));
  const fixture = manifest.cases.find(c => c.name === 'pointers');
  assert.ok(fixture);
  const sourceBytes = Buffer.from(source, 'utf8');
  assert.equal(createHash('sha1').update('blob ' + sourceBytes.length + '\0').update(sourceBytes).digest('hex'), fixture.blob);
  assert.equal(fixture.return, '42');
  assert.equal(fixture.stdout, '');
  assert.equal(bytes.length, COMPILER_BYTES);
  assert.equal(bytes.length, receipt.compiler_bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), COMPILER_SHA256);
  assert.equal(receipt.compiler_sha256, COMPILER_SHA256);
  const compiler = await createCompiler(bytes);
  const canonical = compiler.compile(source);
  assert.equal(canonical.ok, true, JSON.stringify(canonical.diagnostics));
  const ops = [['rt ref value', 'ref! value'], ['rt deref ptr', 'deref! ptr'], ['rt unref ptr', 'unref! ptr']];
  const variants = Array.from({length: 8}, (_, mask) => ops.reduce((src, [rt, bang], i) => {
    assert.ok(src.includes(rt), 'missing operation in immutable fixture');
    return mask & (1 << i) ? src.replace(rt, bang) : src;
  }, source));
  assert.equal(new Set(variants).size, 8);
  for (const variant of variants) {
    const result = compiler.compile(variant);
    assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
    assert.ok(WebAssembly.validate(result.wasm));
    assert.deepEqual(result.wasm, canonical.wasm);
    const guest = await WebAssembly.compile(result.wasm);
    assert.deepEqual(WebAssembly.Module.imports(guest), []);
    const instance = await WebAssembly.instantiate(guest, {});
    assert.equal(instance.exports.main(), 42n);
  }

  const reported = [
    '// LANGUAGE PREVIEW — compiles and runs in this browser playground.',
    '// Runs on the pinned Rust/Wasm compiler; Java/LLVM parity is not claimed.',
    '// Typed pointers; no * or & pointer syntax.',
    'pub fnc main(): int {',
    '  let value: int = 42;',
    '  val Pointer<int> ptr = ref! value;',
    '  stdio.println(ptr);',
    '  val answer = deref! ptr;',
    '  rt unref ptr;',
    '  return answer;',
    '}'
  ].join('\n');
  const rejected = compiler.compile(reported);
  assert.equal(rejected.ok, false);
  assert.equal(Object.hasOwn(rejected, 'wasm'), false);
  assert.match(rejected.diagnostics?.[0]?.message ?? '', /^E_POINTER_PROFILE:/);
  assert.equal(rejected.diagnostics[0].line, 7);
  assert.equal(rejected.diagnostics[0].column, 3);
  for (const [original, replacement, code] of [
    ['rt ref value', 'rt ref other', 'E_POINTER_PLACE'],
    ['rt deref ptr', 'rt deref other', 'E_POINTER_AUTHORITY'],
    ['rt unref ptr', 'rt unref other', 'E_POINTER_AUTHORITY'],
    ['rt ref value', 'ref ! value', 'E_POINTER_SYNTAX'],
    ['return answer;', 'return ptr;', 'E_POINTER_ESCAPE'],
    ['rt unref ptr;', '', 'E_POINTER_SYNTAX'],
  ]) {
    assert.ok(source.includes(original));
    const r = compiler.compile(source.replace(original, replacement));
    assert.equal(r.ok, false);
    assert.equal(Object.hasOwn(r, 'wasm'), false);
    assert.ok(r.diagnostics?.[0]?.message.startsWith(code + ':'), JSON.stringify(r.diagnostics));
  }
  const recovered = compiler.compile(variants[7]);
  assert.equal(recovered.ok, true, JSON.stringify(recovered.diagnostics));
  assert.deepEqual(recovered.wasm, canonical.wasm);
});
