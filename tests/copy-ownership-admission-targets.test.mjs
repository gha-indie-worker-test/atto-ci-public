// Target corpus admission check, not actual backend execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const c=JSON.parse(readFileSync(new URL('../contracts/copy-ownership-parity-v1.json',import.meta.url),'utf8'));
const get=id=>{const x=c.cases.find(x=>x.id===id);assert.ok(x,id);return x;};
test('nominal deep opt-in cannot be inferred from flat layout or root-only consent',()=>{
 for(const id of ['deep-no-opt-in','deep-wrong-self','deep-nested-no-opt-in']){
  assert.deepEqual(get(id).expect,{kind:'semantic_reject',diagnostic:'E_COPY_OPT_IN_REQUIRED'});
 }
 assert.deepEqual(get('deep-flat-opt-in').expect,{kind:'execute',value:42});
 assert.deepEqual(get('deep-nested-detach').expect,{kind:'execute',value:42});
});
test('shallow copy freeze, loan escape and transfer denial retain distinct target codes',()=>{
 for(const id of ['shallow-original-write','shallow-copy-write','shallow-nested-overlap']){
  assert.deepEqual(get(id).expect,{kind:'semantic_reject',diagnostic:'E_COPY_READONLY'});
 }
 assert.deepEqual(get('shallow-escape').expect,{kind:'semantic_reject',diagnostic:'E_COPY_LOAN_ESCAPE'});
 assert.deepEqual(get('shallow-source-move').expect,{kind:'semantic_reject',diagnostic:'E_COPY_LOAN'});
 for(const id of ['shallow-flat-independent','shallow-lexical-release','shallow-independent-field','shallow-replace-whole-field']){
  assert.deepEqual(get(id).expect,{kind:'execute',value:42});
 }
});
test('target integrity checks never promote compiler execution status',()=>{
 assert.equal(c.status,'TARGET_NOT_EXECUTED');
 assert.ok(c.backendProfiles.every(p=>p.status==='NOT_EXECUTED'));
});
