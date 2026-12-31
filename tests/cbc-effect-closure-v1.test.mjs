import test from 'node:test';
import assert from 'node:assert/strict';
function infer(nodes) {
 const sets=new Map(Object.entries(nodes).map(([k,v])=>[k,new Set(v.direct)]));
 let changed=true; while(changed){changed=false;for(const [k,v] of Object.entries(nodes))for(const c of v.calls)for(const e of sets.get(c)??['unknown'])if(!sets.get(k).has(e)){sets.get(k).add(e);changed=true;}}
 return sets;
}
function admits(effects,ceiling){return !effects.has('unknown')&&[...effects].every(e=>ceiling.includes(e));}
test('recursive and exceptional edge closure',()=>{
 const r=infer({a:{direct:[],calls:['b']},b:{direct:['alloc'],calls:['a','err']},err:{direct:['throw'],calls:[]}});
 assert.deepEqual([...r.get('a')].sort(),['alloc','throw']); assert.equal(admits(r.get('a'),['alloc']),false); assert.equal(admits(r.get('a'),['alloc','throw']),true);
});
test('unknown indirect calls and transitive suspension fail closed',()=>{
 const r=infer({a:{direct:[],calls:['b']},b:{direct:['suspend'],calls:['ffi']}});
 assert.equal(admits(r.get('a'),['suspend']),false); assert.equal(admits(r.get('a'),[]),false); assert.equal(r.get('a').has('unknown'),true);
});
