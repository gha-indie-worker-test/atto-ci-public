// Structural candidate inventory only; cannot authenticate compiler execution.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load = p => JSON.parse(readFileSync(new URL(p, import.meta.url),'utf8'));
const parent = load('../contracts/atto-theatre-module-targets-v1.json');
const candidate = load('../contracts/theatre-transaction-recovery-candidate-v1.json');
function validate(c) {
  assert.equal(c.status,'PROPOSED_NOT_GUEST_EXECUTED');
  assert.equal(c.productionOwner,parent.productionOwner);
  assert.equal(c.parent,'contracts/atto-theatre-module-targets-v1.json');
  assert.equal(c.candidateModule,'std.theatre.transaction');
  assert.equal(c.hostWitness.classification,'HOST_WITNESS_ONLY');
  const ids = c.cases.map(x => x.id);
  assert.deepEqual(ids,Array.from({length:12},(_,i)=>'TXR'+String(i+1).padStart(2,'0')));
  assert.ok(c.cases.every(x=>typeof x.expectation==='string'&&x.expectation.length>0));
  assert.deepEqual(Object.keys(c.backends).sort(),Object.keys(parent.backends).sort());
  for(const [key,b] of Object.entries(c.backends)){
    assert.equal(b.repository,parent.backends[key].repository);
    assert.deepEqual(Object.keys(b.cases).sort(),ids.slice().sort());
    assert.ok(Object.values(b.cases).every(v=>v==='NOT_EXECUTED'),'host evidence must not promote a guest cell');
  }
}
validate(candidate);
for(const mutate of [
  c=>{c.backends.java.cases.TXR01='PASSED'},
  c=>{delete c.backends.llvm},
  c=>{delete c.backends.rs.cases.TXR12},
  c=>{c.hostWitness.classification='GUEST_EXECUTED'},
  c=>{c.cases[1].id=c.cases[0].id}
]){
  const bad=structuredClone(candidate);mutate(bad);assert.throws(()=>validate(bad));
}
console.log('PASS candidate inventory: '+Object.keys(candidate.backends).length+' backends × '+candidate.cases.length+' cases; 5 negative controls');
