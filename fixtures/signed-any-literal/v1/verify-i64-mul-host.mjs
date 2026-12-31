// Compare compiled native C and freestanding Wasm with exact BigInt products.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const MIN = -(1n << 63n), MAX = (1n << 63n) - 1n;
const u = x => BigInt.asUintN(64,x), s = x => BigInt.asIntN(64,x);
const fits = x => x >= MIN && x <= MAX;
const cases = new Map();
const add = (a,b) => { if (fits(a) && fits(b)) cases.set(`${a},${b}`, [a,b]); };
const edge = new Set([MIN,MIN+1n,MAX,MAX-1n,-2n,-1n,0n,1n,2n]);
for (let k=0n; k<63n; k++) for (const d of [-1n,0n,1n]) for (const sign of [-1n,1n]) {
  const x = sign*((1n<<k)+d); if (fits(x)) edge.add(x);
}
for (const a of edge) {
  for (const b of edge) add(a,b);
  if (a !== 0n) for (const bound of [MIN,MAX]) for (const d of [-1n,0n,1n]) {
    const b = bound/a+d; add(a,b); add(b,a);
  }
}
let state = 0x123456789abcdefn;
function next() { state=u(state^(state<<13n));state=u(state^(state>>7n));state=u(state^(state<<17n));return state; }
for (let i=0;i<16384;i++) {
  const a=s(next()), b=s(next()); add(a,b); add(a,s(b >> BigInt(i%64)));
}
const inputs = [...cases.values()];
const r = spawnSync(process.argv[2], [], {input:inputs.map(([a,b])=>`${u(a)} ${u(b)}\n`).join(''),encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024});
assert.ifError(r.error); assert.equal(r.status,0,r.stderr); assert.equal(r.stderr,'');
const lines = r.stdout.trim().split('\n'); assert.equal(lines.length,inputs.length);
const module = new WebAssembly.Module(readFileSync(process.argv[3]));
assert.deepEqual(WebAssembly.Module.imports(module),[]);
const w = new WebAssembly.Instance(module).exports;
let accepted=0, rejected=0;
for (const [i,[a,b]] of inputs.entries()) {
  const p=a*b, ok=fits(p), bits=ok?u(p):0n;
  if (ok) accepted++; else rejected++;
  assert.equal(lines[i],`${Number(ok)} ${bits} ${Number(ok)} ${bits}`,`native ${a},${b}`);
  assert.equal(w.mul_admit(a,b),Number(ok),`Wasm admission ${a},${b}`);
  assert.equal(u(w.mul_bits(a,b)),bits,`Wasm value ${a},${b}`);
}
assert.ok(accepted>0 && rejected>0);
console.log(JSON.stringify({cases:inputs.length,accepted,rejected,nativePass:inputs.length,wasmPass:inputs.length,compilerExecuted:false,backendParityCertified:false}));
