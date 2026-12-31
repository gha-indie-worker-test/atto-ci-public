// HOST_REFERENCE_ONLY; independent Java execution against the shared oracle.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = new URL('./', import.meta.url);
function run(exe, args, input) {
  const r = spawnSync(exe, args, { input, encoding: 'utf8', timeout: 30000, maxBuffer: 4*1024*1024 });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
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
for (const k of [-1,63,64,65,0xffffffff]) for (const x of [0n,1n,-1n]) inputs.push({x,k,ok:false,bits:0n});
const out = run(process.env.JAVA || 'java', ['-cp', process.argv[2], 'CheckedI64PowerOfTwo'], inputs.map(({x,k}) => `${x} ${k}\n`).join('')).trim().split('\n');
assert.equal(out.length, inputs.length);
for (const [i,{ok,bits}] of inputs.entries()) assert.equal(out[i], `${Number(ok)} ${bits} ${Number(ok)} ${bits}`, `Java input ${i}`);
console.log(JSON.stringify({cases:inputs.length,javaPass:inputs.length,compilerExecuted:false,backendParityCertified:false}));
