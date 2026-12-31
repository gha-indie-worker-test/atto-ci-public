// Execute independently compiled C references; never promote Atto backend evidence.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('./', import.meta.url);
const run = (exe, args, input) => {
  const r = spawnSync(exe, args, {input, encoding:'utf8', timeout:30000, maxBuffer:4*1024*1024});
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const corpus = JSON.parse(run(process.execPath, [fileURLToPath(new URL('checked-i64-power-of-two-corpus.mjs', root)), '--emit']));
assert.equal(corpus.compilerExecuted, false);
assert.equal(corpus.backendParityCertified, false);
const inputs = corpus.cases.map(c => {
  const m = /^pow2-(\d+)-([np])(\d+)$/.exec(c.id);
  assert.ok(m, c.id);
  const x = BigInt(m[3]) * (m[2] === 'n' ? -1n : 1n);
  const k = Number(m[1]);
  const ok = c.expected.kind === 'value';
  return {x,k,ok,bits:ok ? BigInt.asUintN(64,BigInt(c.expected.i64)) : 0n};
});
// Explicit invalid exponent boundaries (uint32_t domain).
for (const k of [63,64,65,0xffffffff]) for (const x of [0n,1n,-1n]) inputs.push({x,k,ok:false,bits:0n});
const input = inputs.map(({x,k}) => `${x} ${k}\n`).join('');
const out = run(process.argv[2], [], input).trim().split('\n');
assert.equal(out.length, inputs.length);
const bytes = readFileSync(process.argv[3]);
const mod = new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(mod), []);
const wasm = new WebAssembly.Instance(mod).exports;
for (const [i,{x,k,ok,bits}] of inputs.entries()) {
  const e = `${Number(ok)} ${bits} ${Number(ok)} ${bits}`;
  assert.equal(out[i], e, `native input ${i}`);
  assert.equal(wasm.candidate_admit(x,k), Number(ok));
  assert.equal(BigInt.asUintN(64,wasm.candidate_bits(x,k)), bits);
  assert.equal(wasm.reference_admit(x,k), Number(ok));
  assert.equal(BigInt.asUintN(64,wasm.reference_bits(x,k)), bits);
}
console.log(JSON.stringify({cases:inputs.length,nativePass:inputs.length,wasmPass:inputs.length,compilerExecuted:false,backendParityCertified:false}));
