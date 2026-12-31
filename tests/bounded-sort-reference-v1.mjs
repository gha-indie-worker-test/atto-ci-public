// Reference-only validation; does not execute an Atto compiler.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const root=new URL('../fixtures/natural-sort-v1/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('bounded-reference-v1.json',root),'utf8'));
assert.equal(manifest.status,'REFERENCE_CANDIDATE_NOT_GENERAL_BACKEND_PARITY');
assert.deepEqual(Object.keys(manifest.backendResults).sort(),['cranelift','forge','java','js','llvm','net','rs','wasm']);
assert.ok(Object.values(manifest.backendResults).every(x=>x==='NOT_EXECUTED_FULL_PROFILE'));
assert.equal(manifest.cases.length,3);
const expectedIds=['bounded-i64-static-ascending','bounded-i64-generic-descending','bounded-i64-immutable-tuple-reject'];
assert.deepEqual(manifest.cases.map(c=>c.id),expectedIds);
const blob=(b)=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
for(const c of manifest.cases){
 assert.equal(c.path,c.id+'.atto');
 const raw=readFileSync(new URL(c.path,root));
 assert.equal(blob(raw),c.blob);
 const source=raw.toString('utf8');
 if(c.expected.kind==='stdout'){
  const match=source.match(/val Array<int> slots = \[(-?\d+(?:,-?\d+)*)\];/);
  assert.ok(match);const values=match[1].split(',').map(BigInt);
  const desc=c.id.includes('descending');
  assert.ok(source.includes(desc?'slots.sort_desc();':'Integer.sort(slots);'));
  assert.deepEqual([...source.matchAll(/stdio\.println\(slots\[(\d+)\]\)/g)].map(x=>Number(x[1])),[0,1,2,3,4]);
  values.sort((a,b)=>a===b?0:(a<b?-1:1)*(desc?-1:1));
  assert.equal(values.join('\n')+'\n',c.expected.value);
 }else{
  assert.equal(c.expected.kind,'compile_reject');assert.equal(c.expected.noArtifact,true);
  assert.equal(c.expected.positiveControl,expectedIds[0]);
  assert.match(source,/const slots = tuple\(/);assert.match(source,/Integer\.sort\(slots\);/);
 }
}
let cases=0,comparisons=0,mutants=0;
function sort(bits,n,desc,omit=false){
 const a=Array.from({length:n},(_,i)=>({key:(bits>>i)&1,id:i}));
 for(let pass=1;pass<n;pass++)for(let j=0;j<n-pass;j++){
  if(omit&&pass===n-1&&j===0)continue;
  if(!omit)comparisons++;
  if(desc?a[j].key<a[j+1].key:a[j].key>a[j+1].key)[a[j],a[j+1]]=[a[j+1],a[j]];
 }return a.map(x=>x.id).join(',');
}
for(let n=1;n<=16;n++)for(const desc of [false,true]){
 let witnessed=false;
 for(let bits=0;bits<2**n;bits++){
  const ref=Array.from({length:n},(_,i)=>({key:(bits>>i)&1,id:i})).sort((a,b)=>(desc?b.key-a.key:a.key-b.key)||a.id-b.id).map(x=>x.id).join(',');
  assert.equal(sort(bits,n,desc),ref);cases++;
  if(!witnessed&&n>=2&&sort(bits,n,desc,true)!==ref){witnessed=true;mutants++;}
 }
 if(n>=2)assert.ok(witnessed);
}
assert.deepEqual([cases,comparisons,mutants],[262140,27787256,30]);
console.log('BOUNDED_SORT_REFERENCE_PASS fixtures=3 cases=262140 comparisons=27787256 mutation_witnesses=30 implementation_proof=0');
