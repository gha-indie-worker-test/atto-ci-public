import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const repoRoot=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(readFileSync(new URL('../fixtures/design-pattern-guests-v1/manifest.json',import.meta.url)));
const ledger=JSON.parse(readFileSync(new URL('../evidence/design-patterns/historical-execution-ledger.json',import.meta.url)));
// Each receipt binds the fixture tree at its own recorded fixture_head; the working
// manifest has since grown (48 -> 51 cases, plus re-pinned blobs), so resolve the
// historical manifest per fixture_head and bind rows against that snapshot.
const manifestCache=new Map();
function manifestAt(head){
 if(!manifestCache.has(head)){
  manifestCache.set(head,JSON.parse(execFileSync('git',['show',`${head}:fixtures/design-pattern-guests-v1/manifest.json`],{cwd:repoRoot,encoding:'utf8'})));
 }
 return manifestCache.get(head);
}
test('historical receipts bind fixture bytes and outputs without promoting fresh status',()=>{
 assert.equal(ledger.schema,'atto.design-pattern-historical-execution-ledger.v1');
 assert.equal(ledger.profiles.length,9);
 assert.equal(new Set(ledger.profiles.map(p=>p.profile)).size,9);
 assert.deepEqual(ledger.profiles.map(p=>p.receipt.matched),[48,25,21,20,15,6,4,4,25]);
 for(const p of ledger.profiles){
  const r=p.receipt;
  assert.ok(p.runner_id>0&&p.executed_step_count>0);
  for(const sha of [r.fixture_head,r.fixture_tree,r.compiler_head,r.compiler_tree])assert.match(sha,/^[a-f0-9]{40}$/);
  const bound=manifestAt(r.fixture_head);
  assert.equal(r.rows.length,bound.cases.length);
  let matched=0;
  for(let i=0;i<r.rows.length;i++){
   const row=r.rows[i],c=bound.cases[i];
   assert.equal(row.id,c.id);assert.equal(row.source_blob,c.blob);
   if(row.status==='GUEST_MATCH'){
    matched++;
    if(row.results){
     assert.equal(row.results.length,2);assert.deepEqual(row.results.map(x=>x.opt),['O0','O2']);
     for(const x of row.results){assert.equal(x.actual.value,c.expected.value);assert.equal(x.actual.stdout,c.expected.stdout);}
    }else if(row.actual){assert.equal(row.actual.value,c.expected.value);assert.equal(row.actual.stdout,c.expected.stdout);}
    else{assert.equal(String(row.actual_exit),c.expected.value);assert.equal(row.stdout,c.expected.stdout);}
   }else assert.ok(['COMPILER_REJECTED','SOURCE_CHECK_REJECTED'].includes(row.status),'unrecognized historical outcome');
  }
  assert.equal(matched,r.matched);
  assert.equal(p.job_conclusion,matched===bound.cases.length?'success':'failure');
 }
 // All nine receipts share one row inventory; cross-profile checks run against the
 // first receipt's bound manifest, which carries the same 48-case ordering.
 const first=manifestAt(ledger.profiles[0].receipt.fixture_head);
 assert.deepEqual(first.cases.filter((c,i)=>ledger.profiles.every(p=>p.receipt.rows[i].status==='GUEST_MATCH')).map(c=>c.id),['function-composition','event-sourcing','cqrs','producer-consumer']);
 assert.ok(manifest.cases.every(c=>c.status==='NOT_EXECUTED'),'do not promote current status from historical ledger');
 assert.ok(manifest.cases.length>=first.cases.length,'working manifest only grows past historical receipts');
});

test('Java strict and legacy profile union is historical only',()=>{
 const legacy=ledger.profiles.find(p=>p.profile==='java-jvm').receipt;
 const strict=ledger.profiles.find(p=>p.profile==='java-jvm-strict-standalone').receipt;
 // The union counts are row-index based across the two receipts; pin the shared
 // inventory first so the indices mean the same case on both sides.
 assert.deepEqual(legacy.rows.map(r=>r.id),strict.rows.map(r=>r.id));
 assert.equal(legacy.rows.filter((r,i)=>r.status==='GUEST_MATCH'||strict.rows[i].status==='GUEST_MATCH').length,39);
 assert.equal(legacy.rows.filter((r,i)=>r.status!=='GUEST_MATCH'&&strict.rows[i].status==='GUEST_MATCH').length,18);
});