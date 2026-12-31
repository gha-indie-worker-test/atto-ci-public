import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const module=new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(module),[]);
const e=new WebAssembly.Instance(module).exports;
const max=(1n<<64n)-1n,u=x=>BigInt.asUintN(64,x);
const b=[0n,1n,2n,(1n<<32n)-1n,1n<<32n,(1n<<53n)-1n,1n<<53n,(1n<<53n)+1n,(1n<<63n)-1n,1n<<63n,max-2n,max-1n,max];
let count=0;
for(const x of b)for(const cap of b){
 const [ok,v]=e.increment(x,cap),[rok,r,o]=e.release(cap,x);
 if(x<cap){assert.equal(ok,1);assert.equal(u(v),x+1n);assert.equal(rok,1);assert.equal(u(r),x+1n);assert.equal(u(o),cap-x-1n)}
 else {assert.deepEqual([ok,v],[0,0n]);assert.deepEqual([rok,r,o],[0,0n,0n])}
 count++;
}
assert.deepEqual(e.increment(max,max),[0,0n]);
assert.deepEqual(e.release(max,max-1n),[1,-1n,0n]);
assert.throws(()=>e.increment(1,2),TypeError);
console.log("COUNTER_WASM_PASS issues="+count+" releases="+count+" controls=3 WASM_REFERENCE_ONLY");
