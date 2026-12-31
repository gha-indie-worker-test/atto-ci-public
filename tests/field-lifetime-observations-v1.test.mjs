import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const observationBytes=readFileSync(new URL('../contracts/field-lifetime-observations-v1.json',import.meta.url));
const observed=JSON.parse(observationBytes);
const profileBytes=readFileSync(new URL('../contracts/field-lifetime-source-profile-v1.json',import.meta.url));
const source=JSON.parse(profileBytes);

const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
// Immutable historical receipts: a new observation needs its own reviewed
// evidence revision, not a replacement of a commit, tree or receipt URL.
test('historical observation and source profile bytes are pinned',()=>{
  assert.equal(gitBlob(observationBytes),'c8d00cfead4ee89ae07c38ffab64421068e42e6b');
  assert.equal(gitBlob(profileBytes),'bc5f8e4cc3d845dbb73e4ed36a46ee9755f57605');
});

// This is a historical observation, not a mutable certification ledger.
function validateHistoricalCounts(row) {
  const expected = row.repo === 'atto-lang/atto-source.java' ? [0,9,2]
    : ['atto-lang/atto-source.rs','atto-lang/atto-runtime.wasm'].includes(row.repo) ? [8,11,0] : [0,11,0];
  assert.deepEqual([row.positive_guest_executed,row.negative_rejected,row.negative_admitted],expected,'historical count drift: '+row.repo);
}
function validate(doc){
  assert.equal(doc.schema,'atto.field-lifetime-observations.v1');
  assert.equal(doc.full_parity_certified,false);
  assert.equal(doc.profile_blob,createHash('sha1').update('blob '+profileBytes.length+'\0').update(profileBytes).digest('hex'));
  assert.equal(doc.observations.length,11);
  assert.deepEqual(doc.observations.map(r=>r.repo).sort(),Object.keys(source.backend_targets).sort());
  const receipts=new Set();
  for(const row of doc.observations){
    assert.deepEqual(Object.keys(row).sort(),['commit','negative_admitted','negative_rejected','notes','positive_guest_executed','receipt','repo','status','tree']);
    assert.match(row.commit,/^[a-f0-9]{40}$/); assert.match(row.tree,/^[a-f0-9]{40}$/);
    assert.notEqual(row.commit,'0'.repeat(40)); assert.notEqual(row.tree,'0'.repeat(40));
    assert.ok(typeof row.notes==='string' && row.notes.trim().length>0);
    // Historical snapshot categories are fixed; a later observation belongs
    // in a separately reviewed evidence update, not a silent relabeling.
    const expectedStatus={
      'atto-lang/atto-source.rs':'REFERENCE_GUEST_EXECUTED',
      'atto-lang/atto-runtime.wasm':'SHARED_COMPILER_GUEST_EXECUTED',
      'atto-lang/atto-source.atto':'BOOTSTRAP_NOT_EXECUTED',
      'atto-lang/atto-source.realtime':'BOOTSTRAP_NOT_EXECUTED',
      'atto-lang/atto-source.hdl':'SPECIALIZED_PROFILE_DISCOVERY'
    }[row.repo]??'DISCOVERY_FAILED';
    assert.equal(row.status,expectedStatus);
    const bootstrap = ['atto-lang/atto-source.atto','atto-lang/atto-source.realtime'].includes(row.repo);
    assert.equal(row.status==='BOOTSTRAP_NOT_EXECUTED',bootstrap);
    assert.equal(row.status==='SPECIALIZED_PROFILE_DISCOVERY',row.repo==='atto-lang/atto-source.hdl');
    if(row.status==='BOOTSTRAP_NOT_EXECUTED'){
      assert.equal(row.receipt,null);assert.equal(row.positive_guest_executed,null);
      assert.equal(row.negative_rejected,null);assert.equal(row.negative_admitted,null);
      continue;
    }
    assert.match(row.receipt,/^https:\/\/github\.com\/[a-z0-9-]+\/atto-ci\/actions\/runs\/\d+\/job\/\d+$/);
    assert.ok(!receipts.has(row.receipt),'receipt job reused across targets');
    receipts.add(row.receipt);
    for(const [key,limit] of [['positive_guest_executed',8],['negative_rejected',11],['negative_admitted',11]]) {
      assert.ok(Number.isSafeInteger(row[key]) && row[key]>=0 && row[key]<=limit, key);
    }
    assert.equal(row.negative_rejected+row.negative_admitted,11);
    validateHistoricalCounts(row);
    if(row.status==='REFERENCE_GUEST_EXECUTED'||row.status==='SHARED_COMPILER_GUEST_EXECUTED'){
      assert.equal(row.repo,row.status==='REFERENCE_GUEST_EXECUTED'?'atto-lang/atto-source.rs':'atto-lang/atto-runtime.wasm');
      assert.equal(row.positive_guest_executed,8);assert.equal(row.negative_rejected,11);
    }else {
      assert.ok(['DISCOVERY_FAILED','SPECIALIZED_PROFILE_DISCOVERY'].includes(row.status));
      assert.equal(row.positive_guest_executed,0);
    }
  }
}
test('observations preserve evidence boundaries and all eleven targets',()=>validate(observed));
test('unsupported rejection cannot promote into executable parity',()=>{
  for(const mutate of [d=>d.full_parity_certified=true,d=>d.observations.find(r=>r.repo.endsWith('.llvm')).status='REFERENCE_GUEST_EXECUTED',d=>d.observations.find(r=>r.repo.endsWith('.realtime')).negative_rejected=11,d=>d.observations.pop()]){
    const d=structuredClone(observed);mutate(d);assert.throws(()=>validate(d));
  }
});

test('reject malformed observation counts and unauthorized profile reclassification',()=>{
  const java=d=>d.observations.find(r=>r.repo.endsWith('.java'));
  const llvm=d=>d.observations.find(r=>r.repo.endsWith('.llvm'));
  for(const mutate of [
    d=>{java(d).negative_rejected=-1;java(d).negative_admitted=12;},
    d=>{java(d).negative_rejected=9.5;java(d).negative_admitted=1.5;},
    d=>{java(d).negative_rejected='9';java(d).negative_admitted='2';},
    d=>{java(d).positive_guest_executed=9;},
    d=>{llvm(d).status='SPECIALIZED_PROFILE_DISCOVERY';},
    d=>{Object.assign(llvm(d),{status:'BOOTSTRAP_NOT_EXECUTED',receipt:null,positive_guest_executed:null,negative_rejected:null,negative_admitted:null});},
    d=>{d.observations.find(r=>r.repo.endsWith('.hdl')).status='DISCOVERY_FAILED';}
  ]){
    const d=structuredClone(observed);mutate(d);assert.throws(()=>validate(d));
  }
});

test('reject ambiguous historical evidence identities and silent downgrades',()=>{
  const row=(d,name)=>d.observations.find(r=>r.repo.endsWith('.'+name));
  for(const mutate of [
    d=>{row(d,'rs').status='DISCOVERY_FAILED';row(d,'rs').positive_guest_executed=0;},
    d=>{row(d,'wasm').status='DISCOVERY_FAILED';row(d,'wasm').positive_guest_executed=0;},
    d=>{row(d,'llvm').receipt=row(d,'java').receipt;},
    d=>{row(d,'java').commit='0'.repeat(40);},
    d=>{row(d,'forge').tree='0'.repeat(40);},
    d=>{row(d,'wasm').notes=' ';},
    d=>{delete row(d,'atto').notes;},
    d=>{row(d,'java').certified=true;}
  ]){
    const d=structuredClone(observed);mutate(d);assert.throws(()=>validate(d));
  }
});

test('reject every compensated historical negative-count mutation',()=>{
  for(const row of observed.observations.filter(r=>r.status!=='BOOTSTRAP_NOT_EXECUTED')){
    for(let rejected=0;rejected<=11;rejected++){
      if(rejected===row.negative_rejected)continue;
      const d=structuredClone(observed);
      const target=d.observations.find(r=>r.repo===row.repo);
      target.negative_rejected=rejected;
      target.negative_admitted=11-rejected;
      assert.throws(()=>validate(d),/historical count drift|Expected values to be strictly equal/);
    }
  }
});
