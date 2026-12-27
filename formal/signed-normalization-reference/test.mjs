import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {instance} = await WebAssembly.instantiate(readFileSync(process.argv[2]));
const normalize = instance.exports.normalize;
const min = -(1n<<63n), max = (1n<<63n)-1n, mask=(1n<<64n)-1n;
const edges=[min,min+1n,-(1n<<62n),-3n,-2n,-1n,0n,1n,2n,3n,1n<<62n,max-1n,max];
let rng=0x2abf31c9b0041a9dn, cases=0;
function next(){rng^=(rng<<13n)&mask; rng^=rng>>7n; rng^=(rng<<17n)&mask; return BigInt.asIntN(64,rng);}
function check(a,d){const m=d<0n?-d:d;const expected=d===0n?-1n:((a%m)+m)%m;assert.equal(normalize(a,d),expected,'NORMALIZATION_MISMATCH');cases++;}
for(const a of edges) for(const d of edges) check(a,d);
for(let i=0;i<250000;i++) check(next(),next());
assert.equal(cases,250169);
console.log(`NORMALIZATION_WASM_PASS cases=${cases}`);
