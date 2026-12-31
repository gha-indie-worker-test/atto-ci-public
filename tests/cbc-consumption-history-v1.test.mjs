import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdmissionGate, REQUIRED} from '../src/cbc-admission-v1.mjs';

// Finite local authority model only: the adapter is trusted and synthetic.
// Two gates, two artifact identities, four retained decision slots, depth 3.
const requests = ['c','d'].map(c => Object.freeze({backend:'rs',head:'a'.repeat(40),tree:'b'.repeat(40),artifact:c.repeat(64)}));
const evidence = q => ({...q,status:'PASS',executedSteps:1,positiveGuest:true,negativeGuest:true,
  obligations:new Map(REQUIRED.map(id => [id,{...q,status:'PROVED',scope:'implementation'}]))});
const ops = [];
for(let g=0;g<2;g++) for(let i=0;i<2;i++) {
  ops.push({kind:'issue',g,i,slot:2*g+i});
  for(let slot=0;slot<4;slot++) ops.push({kind:'consume',g,i,slot});
  ops.push({kind:'forge',g,i,slot:2*g+i});
}
async function replay(history, mutant='') {
  const gates = Array.from({length:2},()=>createAdmissionGate(async q=>evidence(q)));
  const actual = Array(4).fill(null), model = Array(4).fill(null);
  for(const {kind,g,i,slot} of history) {
    if(kind==='issue') {
      actual[slot]=await gates[g](requests[i]);
      assert.equal(actual[slot].admitted,true);
      model[slot]={g,i,unused:true};
      continue;
    }
    const m=model[slot];
    const expected=Boolean(kind==='consume'&&m&&m.unused&&m.g===g&&m.i===i);
    const predicted=Boolean((kind==='consume'||mutant==='forgery')&&m&&(m.unused||mutant==='replay')&&(m.g===g||mutant==='cross-gate')&&(m.i===i||mutant==='wrong-artifact'));
    if(mutant) { if(expected!==predicted)return false; }
    else {
      const token=kind==='forge'?{...actual[slot]}:actual[slot];
      assert.equal(gates[g].consume(token,requests[i]),expected,JSON.stringify(history));
    }
    if(expected)m.unused=false;
  }
  return true;
}
test('bounded decision histories agree with independent single-use authority model',async()=>{
  let histories=0;
  for(const a of ops) for(const b of ops) for(const c of ops) {
    assert.equal(await replay([a,b,c]),true); histories++;
  }
  assert.equal(histories,13824);
});
test('finite oracle detects replay, cross-gate, wrong-artifact and forged-authority mutants',async()=>{
  for(const mutant of ['replay','cross-gate','wrong-artifact','forgery']) {
    let detected=false;
    outer: for(const a of ops) for(const b of ops) for(const c of ops) {
      if(!await replay([a,b,c],mutant)){detected=true;break outer;}
    }
    assert.equal(detected,true,mutant);
  }
});
