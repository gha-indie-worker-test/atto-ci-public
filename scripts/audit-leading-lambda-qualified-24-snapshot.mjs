// Structural audit of transcribed logs, not remote CI authentication.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir=new URL('../fixtures/leading-lambda-result-heads-v2/',import.meta.url);
const data=JSON.parse(readFileSync(new URL('qualified-24-snapshot-receipts-20261203.json',dir)));
const manifest=JSON.parse(readFileSync(new URL('manifest.json',dir)));
const hash=s=>createHash('sha256').update(s).digest('hex');
const sha=s=>typeof s==='string'&&/^[0-9a-f]{40}$/.test(s);
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const routeNames=['forge','cranelift','rs','js','java','llvm','wasm','net-managed','net-nativeaot'];
const current=new Map(manifest.pairs.flatMap(p=>p.fixtures.map(f=>[f.id,{source:f.source,expected:p.expected}])));
function audit(d){
  assert.equal(d.schema,'leading-lambda-v2-qualified-24-snapshot-v1');
  assert.equal(d.corpusHead,'8493404d1da10f1370446ec1cfe08d18033b4b38');
  assert.equal(d.corpusTree,'09bcdd97679c230c0cabbb878755070b0d8ea1f6');
  assert.equal(d.manifestBlob,'3bc023d1062c09c1e1202941cbf420750bd91e48');
  assert.equal(d.fixtures.length,24);
  const cases=new Map();
  for(const f of d.fixtures){
    assert(!cases.has(f.id));
    const x=current.get(f.id);assert(x,'snapshot fixture missing '+f.id);
    assert.equal(f.sourceSha256,hash(x.source));
    assert.deepEqual(f.expected,x.expected);
    cases.set(f.id,f);
  }
  assert.equal(d.receipts.length,9);
  assert.deepEqual(d.receipts.map(r=>r.route).sort(),[...routeNames].sort());
  for(const r of d.receipts){
    assert(sha(r.head)&&sha(r.tree));assert(Number.isSafeInteger(r.runId)&&r.runId>0);assert(Number.isSafeInteger(r.jobId)&&r.jobId>0);
    assert(Number.isSafeInteger(r.steps)&&r.steps>0);
    assert.equal(r.url,'https://github.com/sagitta-stack/atto-ci/actions/runs/'+r.runId+'/job/'+r.jobId);
    assert.equal(r.v1Matches,14);assert.equal(r.v2Matches,24);
    assert.equal(r.rows.length,24);
    const seen=new Set();let returns=0,traps=0,rejects=0;
    const simple=['java','llvm','wasm','net-managed','net-nativeaot'].includes(r.route);
    assert.equal(r.comparison,simple?'outcome/value; trap/rejection semantics from adapter':'manifest-fields');
    for(const row of r.rows){
      const f=cases.get(row.id);assert(f&&!seen.has(row.id));seen.add(row.id);
      assert.equal(row.sourceSha256,f.sourceSha256);assert.equal(row.matches,true);
      const want=simple?(f.expected.compile==='reject'?{outcome:'reject'}:f.expected.outcome==='trap'?{outcome:'trap'}:{outcome:'return',value:f.expected.value}):f.expected;
      assert.deepEqual(row.expected,want);
      for(const [k,v] of Object.entries(want))assert.equal(row.observed[k],v);
      const o=row.observed;
      if(f.expected.compile==='reject'){
        rejects++;for(const k of ['artifactSha256','compilerArtifactSha256','irSha256','wasmSha256','cilSha256','executableHashes','variants'])assert(!Object.hasOwn(o,k));
      }else{
        if(f.expected.outcome==='return')returns++;else traps++;
        if(['forge','cranelift','llvm'].includes(r.route)){
          assert.equal(o.variants.length,2);assert.deepEqual(o.variants.map(x=>x.opt),['0','2']);
          for(const v of o.variants){assert.equal(v.outcome,o.outcome);assert.equal(v.value,o.value);assert(digest(v.artifactSha256??v.binarySha256));}
        }
        if(r.route==='wasm')assert(digest(o.wasmSha256));
        if(['rs','js'].includes(r.route))assert(digest(o.artifactSha256));
        if(r.route.startsWith('net-')){
          assert(digest(o.cilSha256));assert.equal(o.executableHashes.length,r.route==='net-managed'?2:1);
          for(const line of o.executableHashes)assert.match(line,/^[0-9a-f]{64}  /);
        }
      }
    }
    assert.deepEqual([returns,traps,rejects],[12,6,6]);
  }
  const llvm=d.receipts.find(r=>r.route==='llvm'),wasm=d.receipts.find(r=>r.route==='wasm');
  for(const key of ['head','tree','runId','jobId'])assert.equal(wasm[key],llvm[key]);
  assert(sha(wasm.adapter.head)&&sha(wasm.adapter.tree));
  assert.deepEqual(d.summary,{routes:9,v2Matched:216,v1Matched:126,combined:342});
  return {routes:9,v2Rows:216,referencedV1Rows:126,currentManifestCases:current.size,compilerExecution:false,remoteAuthentication:false};
}
const result=audit(data);
const mutants=[
 d=>d.receipts.pop(),d=>d.fixtures.pop(),d=>d.fixtures[0].sourceSha256='0'.repeat(64),
 d=>d.receipts[0].rows.pop(),d=>d.receipts[0].rows[1].id=d.receipts[0].rows[0].id,
 d=>d.receipts[0].rows[0].observed.value='41',d=>d.receipts[0].steps=0,
 d=>d.receipts[0].url='https://example.invalid',d=>d.receipts[0].rows[0].observed.variants[1].value='41',
 d=>d.receipts.find(r=>r.route==='wasm').head='0'.repeat(40),
 d=>d.receipts.find(r=>r.route==='net-nativeaot').rows[0].observed.executableHashes=[],
 d=>d.summary.v2Matched++
];
for(const mutate of mutants){const m=structuredClone(data);mutate(m);assert.throws(()=>audit(m));}
console.log(JSON.stringify({...result,mutationControls:mutants.length}));
