// Executable reference only. BigInt is required for unsigned 64-bit identity.
import assert from 'node:assert/strict';
const MAX=(1n<<64n)-1n;
const valid=x=>typeof x==="bigint"&&x>=0n&&x<=MAX;
function increment(x,cap){
 if(!valid(x)||!valid(cap)||x>=cap)return null;
 return x+1n;
}
function release(issued,released){
 if(!valid(issued)||!valid(released)||released>=issued)return null;
 return {released:released+1n,outstanding:issued-released-1n};
}
const boundary=[0n,1n,2n,(1n<<32n)-1n,1n<<32n,(1n<<53n)-1n,1n<<53n,(1n<<53n)+1n,(1n<<63n)-1n,1n<<63n,MAX-2n,MAX-1n,MAX];
let issues=0,releases=0;
for(const x of boundary)for(const cap of boundary){
 const next=increment(x,cap);
 assert.equal(next,x<cap?x+1n:null);
 if(next!==null){assert(next>x);assert(next<=cap)}
 issues++;
 const a=release(cap,x);
 if(x<cap){assert.deepEqual(a,{released:x+1n,outstanding:cap-(x+1n)});assert(a.outstanding<cap-x)}
 else assert.equal(a,null);
 releases++;
}
for(const invalid of [-1n,MAX+1n,0,Number.MAX_SAFE_INTEGER,NaN,Infinity,"1",null,undefined]){
 assert.equal(increment(invalid,MAX),null);
 assert.equal(increment(0n,invalid),null);
 assert.equal(release(invalid,0n),null);
 assert.equal(release(1n,invalid),null);
}
assert.equal(increment(MAX,MAX),null);
assert.equal(increment(MAX-1n,MAX),MAX);
assert.notEqual((1n<<53n),(1n<<53n)+1n);
assert.equal(Number(1n<<53n),Number((1n<<53n)+1n)); // lossy Number control
assert.equal(BigInt.asUintN(64,MAX+1n),0n); // wrapping control
assert.equal(release(MAX,MAX),null); // duplicate accounting denial (identity external)
assert.deepEqual(release(MAX,MAX-1n),{released:MAX,outstanding:0n});
console.log("COUNTER_BOUNDARY_PASS issues="+issues+" releases="+releases+" invalid=36 controls=6 HOST_REFERENCE_ONLY");
