// Structural audit of already executed hosted receipts, not a CI attestation verifier.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const dir=new URL('../fixtures/leading-lambda-result-heads-v2/',import.meta.url);
const read=n=>readFileSync(new URL(n,dir));
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const bytes=read('manifest.json'),manifest=JSON.parse(bytes);
const index=JSON.parse(read('qualified-40-route-index-20261203.json'));
const routes=['rs','js','net','cranelift','java','forge','llvm','wasm','net-nativeaot'];
const sha=s=>typeof s==='string'&&/^[0-9a-f]{40}$/.test(s);
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const fixtures=new Map(manifest.pairs.flatMap(p=>p.fixtures.map(f=>[f.id,{source:f.source,expected:p.expected}])));
const inputs=new Map(index.sources.map(s=>[s.file,read(s.file)]));
function audit(d,overrides=new Map()){
  assert.equal(d.schema,'leading-lambda-v2-40-route-index-v1');
  assert.equal(d.manifestBlob,blob(bytes));assert.equal(d.manifestSha256,hash(bytes));
  assert.equal(manifest.pairs.length,20);assert.equal(fixtures.size,40);
  assert.equal(d.sources.length,4);
  assert.deepEqual(Object.keys(d.jobs).sort(),[...routes].sort());
  const seen=new Map(),jobs=new Set();
  let returns=0,traps=0,rejections=0;
  for(const src of d.sources){
    const raw=inputs.get(src.file);assert(raw);assert.equal(blob(raw),src.blob);
    const file=overrides.get(src.file)??JSON.parse(raw);
    assert.equal(file.corpusHead,src.corpusHead);assert.equal(file.corpusTree,src.corpusTree);
    assert(sha(src.corpusHead)&&sha(src.corpusTree));
    for(const route of src.routes){
      assert(!seen.has(route));assert(routes.includes(route));
      const matches=(file.receipts??[file]).filter(r=>r.schema==='leading-lambda-result-heads-v2-'+route+'-receipt'&&r.matches===40);
      assert.equal(matches.length,1,'ambiguous/missing '+route);
      const r=matches[0], [run,job,steps]=d.jobs[route];
      assert(Number.isSafeInteger(run)&&run>0&&Number.isSafeInteger(job)&&job>0&&Number.isSafeInteger(steps)&&steps>0);
      assert(!jobs.has(job));jobs.add(job);
      assert.equal(r.job,'https://github.com/sagitta-stack/atto-ci/actions/runs/'+run+'/job/'+job);
      assert(sha(r.head)&&sha(r.tree));
      assert.equal(r.manifestSha256,d.manifestSha256);
      assert.equal(r.rows.length,40);
      const ids=new Set();let ret=0,trap=0,rej=0;
      for(const row of r.rows){
        const f=fixtures.get(row.id);assert(f&&!ids.has(row.id));ids.add(row.id);
        assert.equal(row.sourceSha256,hash(f.source));assert.deepEqual(row.expected,f.expected);
        assert.equal(row.matches,true);
        for(const [key,v] of Object.entries(f.expected))assert.equal(row.observed[key],v,route+' '+row.id+' '+key);
        if(f.expected.compile==='reject'){
          rej++;for(const key of ['artifactSha256','nativeSha256'])assert(!Object.hasOwn(row.observed,key));
        }else{
          if(f.expected.outcome==='trap')trap++;else ret++;
          if(route!=='java')assert(digest(row.observed.artifactSha256));
          if(route==='net-nativeaot')assert(digest(row.observed.nativeSha256));
        }
      }
      assert.deepEqual([ret,trap,rej],[24,10,6]);
      returns+=ret;traps+=trap;rejections+=rej;seen.set(route,r);
    }
  }
  assert.equal(seen.size,9);
  const l=seen.get('llvm'),w=seen.get('wasm');
  assert.equal(w.head,l.head);assert.equal(w.tree,l.tree);assert(sha(w.wasmHead)&&sha(w.wasmTree));
  assert.equal(seen.get('net').tree,seen.get('net-nativeaot').tree);
  const summary={routes:seen.size,fixtures:fixtures.size,matches:returns+traps+rejections,returns,traps,rejections};
  assert.deepEqual(d.summary,summary);
  return summary;
}
const summary=audit(index);
const mutations=[
 d=>d.sources.pop(),d=>d.sources[0].blob='0'.repeat(40),
 d=>d.sources[0].routes.push('rs'),d=>d.manifestSha256='0'.repeat(64),
 d=>d.jobs.rs[2]=0,d=>d.jobs.rs[1]=d.jobs.js[1],d=>d.summary.matches++,
];
for(const mutate of mutations){const d=structuredClone(index);mutate(d);assert.throws(()=>audit(d));}
const source=index.sources[0].file;
const rowMutants=[
 r=>r.rows.pop(),r=>r.rows[1].id=r.rows[0].id,
 r=>r.rows[0].sourceSha256='0'.repeat(64),r=>r.rows[0].observed.value='41',
 r=>r.rows.find(x=>x.expected.outcome==='trap').observed.reason='generic-trap',
 r=>r.rows.find(x=>x.expected.compile==='reject').observed.guest_artifact=true,
 r=>r.manifestSha256='0'.repeat(64),r=>r.matches=39
];
for(const mutate of rowMutants){
 const f=JSON.parse(inputs.get(source));mutate(f.receipts.find(r=>r.schema==='leading-lambda-result-heads-v2-rs-receipt'));
 assert.throws(()=>audit(index,new Map([[source,f]])));
}
console.log(JSON.stringify({...summary,mutationControls:mutations.length+rowMutants.length,compilerExecution:false,remoteAuthentication:false}));
