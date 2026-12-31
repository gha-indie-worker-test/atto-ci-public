// Historical route-ledger consistency only. No compiler execution or remote attestation.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
function auditQualified(manifest,historical,qualified,manifestBlob,historicBlob) {
  const need=(ok,why)=>{if(!ok)throw Error(why)};
  const sha=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
  const routes={java:"JVM guest",rs:"Rust-generated Wasm guest",llvm:"LLVM native ELF",forge:"Forge generated native C++",wasm:"LLVM frontend via standalone Wasm adapter",net:"Direct CIL managed guest",cranelift:"Cranelift linked native object",js:"generated Node ESM"};
  need(manifest.schema==="leading-lambda-result-heads-v1"&&qualified.schema==="leading-lambda-result-heads-qualified-routes-v1","schema");
  need(sha(manifestBlob)&&sha(historicBlob)&&qualified.manifestBlob===manifestBlob&&qualified.historicLocalReceiptBlob===historicBlob,"input identity");
  const expected=new Map(manifest.fixtures.map(f=>[f.id,f]));
  need(expected.size===manifest.fixtures.length&&manifest.backends.length===Object.keys(routes).length&&new Set(manifest.backends).size===manifest.backends.length&&manifest.backends.every(b=>Object.hasOwn(routes,b)),"inventory");
  const seen=new Set();let matched=0,positive=0,rejected=0;
  const hosted=new Map();
  for(const r of qualified.receipts) {
    need(Object.hasOwn(routes,r.backend)&&!seen.has(r.backend)&&r.route===routes[r.backend],"route");
    seen.add(r.backend);
    need(sha(r.head)&&sha(r.tree)&&r.manifestBlob===manifestBlob,"compiler identity");
    const p=r.provenance;
    if(r.execution==="local") {
      const original=historical.receipts.find(x=>x.backend===r.backend);
      need(original&&p.file==="executed-receipts.json"&&p.blob===historicBlob,"local provenance");
      for(const k of ["head","tree","manifestBlob","route","matches","rows"])need(JSON.stringify(r[k])===JSON.stringify(original[k]),"local receipt mismatch "+k);
    } else {
      need(r.execution==="hosted"&&p.repository==="sagitta-stack/atto-ci"&&Number.isSafeInteger(p.runId)&&p.runId>0&&Number.isSafeInteger(p.jobId)&&p.jobId>0&&Number.isSafeInteger(p.steps)&&p.steps>0&&sha(p.corpusHead)&&sha(p.corpusTree),"hosted provenance");
      need(p.url===`https://github.com/${p.repository}/actions/runs/${p.runId}/job/${p.jobId}`,"hosted URL");
      const key=p.repository+"/"+p.runId+"/"+p.jobId;
      if(hosted.has(key)){
        const previous=hosted.get(key);
        need(new Set([r.backend,previous.backend]).size===2&&[r.backend,previous.backend].every(x=>x==="llvm"||x==="wasm")&&r.head===previous.head&&r.tree===previous.tree&&JSON.stringify(p)===JSON.stringify(previous.provenance),"unapproved shared execution");
      }else hosted.set(key,r);
    }
    const ids=new Set();let count=0;
    need(Array.isArray(r.rows)&&r.rows.length===expected.size,"row inventory");
    for(const row of r.rows){
      const f=expected.get(row.id);
      need(f&&!ids.has(row.id)&&row.fixtureBlob===f.git_blob,"fixture identity");
      ids.add(row.id);
      need(row.outcome==="run"?Number.isSafeInteger(row.exit):row.outcome==="reject"&&!Object.hasOwn(row,"exit"),"outcome");
      const accept=f.expected.compile==="accept";
      const ok=accept?row.outcome==="run"&&row.exit===f.expected.guest_exit:row.outcome==="reject";
      need(row.matches===ok,"match claim");
      if(ok){count++;if(accept)positive++;else rejected++;}
    }
    need(r.matches===count,"route aggregate");matched+=count;
  }
  need(seen.size===manifest.backends.length,"missing route");
  const summary={routes:seen.size,matched,positive,rejected};
  for(const k of Object.keys(summary))need(qualified.summary[k]===summary[k],"summary "+k);
  return {...summary,hostedJobs:hosted.size,scope:"recorded outcomes, not fresh compiler execution"};
}
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const corpus=join(root,'fixtures/leading-lambda-result-heads-v1');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const m=readFileSync(join(corpus,'manifest.json')),h=readFileSync(join(corpus,'executed-receipts.json'));
const manifest=JSON.parse(m),historical=JSON.parse(h),qualified=JSON.parse(readFileSync(join(corpus,'qualified-route-receipts.json')));
for(const f of manifest.fixtures)if(blob(readFileSync(join(root,f.path)))!==f.git_blob)throw Error('fixture bytes changed '+f.id);
const report=auditQualified(manifest,historical,qualified,blob(m),blob(h));
const mutations=[x=>x.receipts.pop(),
x=>x.receipts.push(x.receipts[0]),
x=>x.receipts[1].provenance.steps=0,
x=>x.receipts[1].provenance.url="https://example.invalid",
x=>x.receipts[1].tree="unknown",
x=>x.receipts[0].rows[0].exit=41,
x=>x.receipts[1].rows[0].exit=41,
x=>x.receipts[1].rows[1]=x.receipts[1].rows[0],
x=>x.receipts[1].rows.pop(),
x=>x.receipts[1].matches--,
x=>x.summary.matched++,
x=>x.receipts[1].route="NativeAOT",
x=>x.historicLocalReceiptBlob="0".repeat(40),
x=>x.receipts[2].provenance={...x.receipts[1].provenance},
x=>x.receipts.find(r=>r.backend==="wasm").head="0".repeat(40),
x=>x.receipts[1].rows[0].fixtureBlob="0".repeat(40)];
let rejected=0;
for(const mutate of mutations){const c=JSON.parse(JSON.stringify(qualified));mutate(c);try{auditQualified(manifest,historical,c,blob(m),blob(h));}catch{rejected++;}}
if(rejected!==mutations.length)throw Error('mutation escaped');
console.log(JSON.stringify({report,mutationsRejected:rejected,compilerExecution:false}));
