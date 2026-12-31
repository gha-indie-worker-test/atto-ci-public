import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyProjection,verifyCheckout} from '../bin/verify-trap-option-v8-projection.mjs';
const root=new URL('../fixtures/option-result-trap/v8-projection/',import.meta.url);
const m=readFileSync(new URL('manifest.json',root)),s=readFileSync(new URL('status-query.atto',root)),names=['status-query.atto'];
test('pinned source, zero semantic or allocation receipts',()=>assert.deepEqual(verifyCheckout(),{source_fixtures_verified:1,target_profiles:13,semantic_guest_executions:0,allocation_profiles_verified:0,evidence_kind:'SOURCE_INTEGRITY_ONLY'}));
const mutants={
  fake_semantic:x=>x.required_profiles[0].semantic_status='PASS',
  fake_allocation:x=>x.required_profiles[0].allocation_status='VERIFIED',
  manifest_pass:x=>x.status='PASS',
  missing_profile:x=>x.required_profiles.pop(),
  duplicate_profile:x=>x.required_profiles[0]=x.required_profiles[1],
  changed_result:x=>x.source.expected.result=0,
  changed_pin:x=>x.source.git_blob_sha1='0'.repeat(40),
  changed_path:x=>x.source.path='../status-query.atto',
  weakened_claim:x=>x.optimization.requirement='allocation optional',
  dropped_limit:x=>x.optimization.not_claimed.pop()
};
for(const [name,mutate] of Object.entries(mutants))test('reject '+name,()=>{const x=JSON.parse(m);mutate(x);assert.throws(()=>verifyProjection(Buffer.from(JSON.stringify(x,null,2)+'\n'),s,names),/manifest blob drift/);});
test('duplicate keys and equivalent serialized bytes rejected',()=>{const duplicate=m.toString().replace('"status": "AUTHORED_NOT_EXECUTED"','"status": "PASS", "status": "AUTHORED_NOT_EXECUTED"');assert.deepEqual(JSON.parse(duplicate),JSON.parse(m));for(const bad of [Buffer.from(duplicate),Buffer.concat([m,Buffer.from(' ')]),Buffer.concat([Buffer.from([239,187,191]),m])])assert.throws(()=>verifyProjection(bad,s,names),/manifest blob drift/);});
test('source byte mutation rejected',()=>assert.throws(()=>verifyProjection(m,Buffer.concat([s,Buffer.from(' ')]),names),/source blob drift/));
test('missing, extra and duplicate fixtures rejected',()=>{for(const bad of [[],[...names,'extra.atto'],[...names,...names]])assert.throws(()=>verifyProjection(m,s,bad),/unexpected fixture inventory/);});
test('invalid byte carriers rejected',()=>{for(const bad of ['',new Uint8Array(),new Uint8Array(131073)]){assert.throws(()=>verifyProjection(bad,s,names),/invalid byte carrier/);assert.throws(()=>verifyProjection(m,bad,names),/invalid byte carrier/);}});
