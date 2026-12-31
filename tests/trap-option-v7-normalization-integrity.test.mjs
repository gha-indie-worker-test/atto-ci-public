import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {parsePinnedManifest,verifyTrapManifest,verifyCheckout} from '../bin/verify-trap-option-v7-normalization.mjs';
const root=new URL('../fixtures/option-result-trap/v7-normalization/',import.meta.url);
const read=name=>readFileSync(new URL(name,root));
const manifest=()=>JSON.parse(read('manifest.json'));
const names=readdirSync(root).filter(n=>n.endsWith('.atto'));
test('all v7 fixture bytes and target cells are pinned; zero guest executions',()=>{
  assert.deepEqual(verifyCheckout(),{source_fixtures_verified:5,target_profiles:13,
    candidate_cells:65,guest_executions:0,evidence_kind:'SOURCE_INTEGRITY_ONLY'});
});
const mutations={
  fake_manifest_pass:m=>m.status='PASS',fake_case_pass:m=>m.cases[0].status='PASS',
  missing_profile:m=>m.required_backends.pop(),duplicate_profile:m=>m.required_backends[0]=m.required_backends[1],
  missing_case:m=>m.cases.pop(),duplicate_case:m=>m.cases[0]=m.cases[1],
  changed_result:m=>m.cases[0].expected.result=0,changed_stdout:m=>m.cases[0].expected.stdout='',
  changed_pin:m=>m.cases[0].git_blob_sha1='0'.repeat(40),path_escape:m=>m.cases[0].path='../escape.atto',
  allow_artifact:m=>m.cases[3].expected.no_artifact=false,allow_panic_capture:m=>m.cases[4].expected={result:42}
};
for(const [name,mutate] of Object.entries(mutations)) test('reject '+name,()=>{
  const m=manifest();mutate(m);assert.throws(()=>verifyTrapManifest(m,()=>{throw Error('unexpected read');},names),/manifest differs/);
});
test('missing, extra, duplicate fixture names reject',()=>{
  for(const mutant of [names.slice(1),[...names,'extra.atto'],[...names.slice(1),names[1]]])
    assert.throws(()=>verifyTrapManifest(manifest(),read,mutant),/unregistered or missing/);
});
test('each individual fixture mutation rejects',()=>{
  for(const target of names) assert.throws(()=>verifyTrapManifest(manifest(),name=>name===target?Buffer.concat([read(name),Buffer.from(' ')]):read(name),names),/fixture blob drift/);
});
test('invalid fixture byte carriers reject',()=>{
  for(const bad of ['',new Uint8Array(),new Uint8Array(131073)])
    assert.throws(()=>verifyTrapManifest(manifest(),()=>bad,names),/invalid source bytes/);
});
test('duplicate key and semantically equivalent manifest bytes reject',()=>{
  const bytes=read('manifest.json');assert.deepEqual(parsePinnedManifest(bytes),manifest());
  const text=bytes.toString('utf8');
  const duplicate=text.replace('"status": "AUTHORED_NOT_EXECUTED"','"status": "PASS", "status": "AUTHORED_NOT_EXECUTED"');
  assert.notEqual(text,duplicate);assert.deepEqual(JSON.parse(duplicate),manifest());
  for(const mutant of [Buffer.from(duplicate),Buffer.concat([bytes,Buffer.from(' ')]),Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),bytes])])
    assert.throws(()=>parsePinnedManifest(mutant),/manifest blob drift/);
});
