import assert from 'node:assert/strict';
const maxNs=(1n<<24n)-1n,maxSeq=(1n<<40n)-1n,max64=(1n<<64n)-1n;
const ticket=(ns,seq)=>(ns<<40n)|seq;
const namespaces=[1n,2n,0x7fffffn,maxNs-1n,maxNs];
const sequences=[1n,2n,0x7fffffffffn,maxSeq-2n,maxSeq-1n];
const seen=new Set();
for(const ns of namespaces)for(const seq of sequences){
 const value=ticket(ns,seq);
 assert.notEqual(value,0n);assert.notEqual(value,max64);
 assert(!seen.has(value));seen.add(value);
}
for(const ns of namespaces)for(const a of sequences)for(const b of sequences){
 if(a<b)assert(ticket(ns,a)<ticket(ns,b));
}
for(const a of namespaces)for(const b of namespaces)for(const x of sequences)for(const y of sequences){
 if(a!==b||x!==y)assert.notEqual(ticket(a,x),ticket(b,y));
}
assert.equal(ticket(maxNs,maxSeq-1n),max64-1n);
console.log(JSON.stringify({pairs:25,unique:seen.size,namespacePairs:25}));
