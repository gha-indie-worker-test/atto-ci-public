import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function validateExtension(x,base,baseSha,fixtureHashes){
 const fail=m=>{throw Error(m);};
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(x.status!=="TARGET_NOT_CERTIFIED"||x.base_registry.git_blob_sha!==baseSha||!equal(x.backends,base.backends)||x.backends.length!==11)fail("authority or backend mismatch");
 const traces={"pipeline-stage-local-defer":["stage body","stage cleanup","caller resumes","caller cleanup"],"pipeline-stage-retired-recover":["stage cleanup","5","caller error"],"pipeline-stage-prefix-registration":["stage cleanup","caller resumes","41"],"pipeline-stage-outer-catch":["stage cleanup","pipeline error","caller finally"],"pipeline-stage-delegated-throw":["stage cleanup","caller cleanup","pipeline error","pipeline error"],"pipeline-stage-pending-return":["stage finally","stage defer","42","caller defer"],"pipeline-stage-pinned-recover":["stage cleanup","7","stage failure","caller cleanup","42","stage failure"],"pipeline-stage-conditional-registration":["first","between","22","first"]};
 if(x.cases.length!==8||x.fixtures.length!==8||new Set(x.cases.map(c=>c.id)).size!==8||new Set(x.fixtures.map(f=>f.path)).size!==8||new Set(x.fixtures.map(f=>f.case_id)).size!==8)fail("inventory mismatch");
 for(const c of x.cases){
  if(base.cases.some(b=>b.id===c.id)||!equal(c.expected_trace,traces[c.id]))fail("trace or id mismatch");
  if(c.overall_status!=="not_executed"||!equal(Object.keys(c.backend_statuses).sort(),[...x.backends].sort())||!Object.values(c.backend_statuses).every(v=>v==="not_executed"))fail("unsupported evidence promotion");
  const f=x.fixtures.find(f=>f.case_id===c.id);
  if(!f||f.path!=="fixtures/execution-context-unwind-v1/"+c.id+".atto"||base.candidate_guest_fixtures.some(b=>b.path===f.path)||f.git_blob_sha!==fixtureHashes[f.path]||f.expected.kind!=="return"||f.expected.value!==42||!equal(f.expected.stdout,c.expected_trace.join("\n")+"\n"))fail("fixture mismatch");
 }
 return x.cases.length*x.backends.length;
}
test('pipeline extension preserves baseline and pins 88 unexecuted guest obligations',()=>{
 const x=JSON.parse(read('contracts/pipeline-stage-unwind-extension-v1.json'));
 const b=read('contracts/execution-context-unwind-v1.json');
 const hashes=Object.fromEntries(x.fixtures.map(f=>[f.path,gitBlob(read(f.path))]));
 assert.equal(validateExtension(x,JSON.parse(b),gitBlob(b),hashes),88);
 for(const change of [x=>x.cases[0].backend_statuses[x.backends[0]]='passed',x=>x.cases[0].expected_trace.reverse(),x=>x.fixtures[0].git_blob_sha='bad',x=>x.fixtures.pop(),x=>x.base_registry.git_blob_sha='bad']){
  const mutant=structuredClone(x);change(mutant);
  assert.throws(()=>validateExtension(mutant,JSON.parse(b),gitBlob(b),hashes));
 }
});
