import test from 'node:test';
import assert from 'node:assert/strict';
import { proofs, blobId, requireBlob, requireInventory, requireResult } from './replay-proofs.mjs';
const good = {status:0,signal:null,stderr:'',stdout:'unsat\nsat\n'};
const names=proofs.map(p=>p[0]);
test('expected exact ordered outcomes',()=>assert.equal(requireResult(good,'US'),2));
test('missing, extra or reordered outcomes rejected',()=>{
  for(const stdout of ['unsat\n','unsat\nsat\nsat\n','sat\nunsat\n']) assert.throws(()=>requireResult({...good,stdout},'US'));
});
test('unknown, diagnostics and internal blank lines rejected',()=>{
  for(const stdout of ['unknown\nsat\n','unsat\n(error "bad")\nsat\n','unsat\n\nsat\n']) assert.throws(()=>requireResult({...good,stdout},'US'));
});
test('unsuccessful execution and stderr rejected',()=>{
  for(const patch of [{status:1},{signal:'SIGTERM',status:null},{error:new Error('timeout')},{stderr:'warning'}]) assert.throws(()=>requireResult({...good,...patch},'US'));
});
test('blob mutation rejected',()=>{
  const original=Buffer.from('x'); const hash=blobId(original);
  requireBlob(original,hash); assert.throws(()=>requireBlob(Buffer.from('y'),hash));
});
test('missing and unreviewed proof files rejected',()=>{
  requireInventory([...names,'README.md']);
  assert.throws(()=>requireInventory(names.slice(1)));
  assert.throws(()=>requireInventory([...names,'new.smt2']));
});
test('inventory has ten files and 72 expected outcomes',()=>{
  assert.equal(new Set(names).size,10);
  assert.equal(proofs.reduce((n,p)=>n+p[2].length,0),72);
});
