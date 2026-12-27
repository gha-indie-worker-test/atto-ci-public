// Structural audit of recorded results; does not authenticate remote CI or execute compilers.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url))), dir=join(root,'fixtures/leading-lambda-result-heads-v1');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const manifestBytes=readFileSync(join(dir,'manifest.json')), historicalBytes=readFileSync(join(dir,'executed-receipts.json'));
const manifest=JSON.parse(manifestBytes),historical=JSON.parse(historicalBytes);
const data=JSON.parse(readFileSync(join(dir,'qualified-route-receipts.json')));
const sha=s=>typeof s==='string'&&/^[0-9a-f]{40}$/.test(s);
const need=(x,m)=>{if(!x)throw Error(m);};
function audit(d){
  need(d.schema==='leading-lambda-result-heads-qualified-routes-v1','schema');
  need(d.manifestBlob===blob(manifestBytes)&&d.historicLocalReceiptBlob===blob(historicalBytes),'manifest or historical receipt identity');
  const fixtures=new Map(manifest.fixtures.map(f=>[f.id,f]));
  const routes=new Set(), count={routes:0,matched:0,positive:0,rejected:0};
  const all=[...d.receipts,...d.additionalQualification];
  need(d.receipts.length===8&&d.additionalQualification.length===1,'route inventory');
  const expected={java:'JVM guest',rs:'Rust-generated Wasm guest',js:'generated Node ESM',llvm:'LLVM native ELF',wasm:'LLVM frontend via standalone Wasm adapter',net:'Direct CIL managed guest',forge:'Forge generated native C++',cranelift:'Cranelift linked native object'};
  for(const [i,b] of all.entries()){
    const extra=i>=d.receipts.length, key=extra?'net-nativeaot':b.backend;
    need(!routes.has(key)&&Object.hasOwn(expected,b.backend),'duplicate/unknown route '+key); routes.add(key);
    need(b.route===(extra?'NativeAOT guest via Direct CIL':expected[b.backend]),'route identity '+key);
    need(sha(b.head)&&sha(b.tree)&&b.manifestBlob===d.manifestBlob,'compiler identity '+key);
    if(b.backend==='java'){
      need(!extra&&b.execution==='local'&&b.provenance.blob===d.historicLocalReceiptBlob,'local provenance');
      const prior=historical.receipts.find(x=>x.backend==='java');
      for(const k of ['head','tree','rows','matches'])need(JSON.stringify(b[k])===JSON.stringify(prior[k]),'local receipt drift '+k);
    }else{
      const p=b.provenance;
      need(b.execution==='hosted'&&p.repository==='sagitta-stack/atto-ci'&&Number.isSafeInteger(p.runId)&&p.runId>0&&Number.isSafeInteger(p.jobId)&&p.jobId>0&&Number.isSafeInteger(p.steps)&&p.steps>0,'hosted provenance fields');
      need(p.url==='https://github.com/'+p.repository+'/actions/runs/'+p.runId+'/job/'+p.jobId,'job link');
      need(p.corpusHead==='a1c73c1dd4a23b176657e3d47b319767fb1a457b'&&p.corpusTree==='3e9eedf91bf61eb6245b1c61756ac4a53427d3c3','corpus identity');
    }
    if(b.backend==='wasm'){
      const llvm=d.receipts.find(x=>x.backend==='llvm');
      need(b.head===llvm.head&&b.tree===llvm.tree&&b.provenance.jobId===llvm.provenance.jobId,'shared frontend provenance');
      need(b.adapter.repo==='atto-lang/atto-runtime.wasm'&&sha(b.adapter.head)&&sha(b.adapter.tree),'Wasm adapter identity');
    }
    const seen=new Set();let pos=0,neg=0;
    need(b.rows.length===fixtures.size,'incomplete rows '+key);
    for(const row of b.rows){
      const f=fixtures.get(row.id);
      need(f&&!seen.has(row.id)&&row.fixtureBlob===f.git_blob,'row identity '+key); seen.add(row.id);
      if(f.expected.compile==='accept'){
        need(row.outcome==='run'&&row.exit===f.expected.guest_exit&&row.matches===true,'positive row '+key);
        if(extra)need(/^[0-9a-f]{64}$/.test(row.nativeSha256),'native artifact identity');
        pos++;
      }else{
        need(row.outcome==='reject'&&!Object.hasOwn(row,'exit')&&!Object.hasOwn(row,'nativeSha256')&&row.matches===true,'negative row '+key); neg++;
      }
    }
    need(b.matches===pos+neg&&pos===6&&neg===8,'aggregate '+key);
    if(!extra){count.routes++;count.matched+=b.matches;count.positive+=pos;count.rejected+=neg;}
  }
  for(const k of Object.keys(count))need(d.summary[k]===count[k],'summary '+k);
  need(routes.size===9,'total route inventory');
  return {...count,additionalNativeAot:14,totalMatches:count.matched+14};
}
for(const f of manifest.fixtures)need(blob(readFileSync(join(root,f.path)))===f.git_blob,'fixture bytes '+f.id);
const summary=audit(data);
const mutations=[
  d=>d.receipts.pop(),d=>d.receipts[1].rows.pop(),
  d=>d.receipts[1].rows[0].exit=41,d=>d.receipts[1].rows[0].fixtureBlob='0'.repeat(40),
  d=>d.receipts[1].provenance.steps=0,d=>d.receipts[1].provenance.url='https://example.invalid/',
  d=>d.receipts[0].execution='hosted',d=>d.receipts.find(x=>x.backend==='wasm').head='0'.repeat(40),
  d=>d.additionalQualification[0].rows[0].nativeSha256='bad',d=>d.summary.matched++,
  d=>d.receipts[1].rows[6].exit=42,d=>d.historicLocalReceiptBlob='0'.repeat(40)
];
for(const [i,mutate] of mutations.entries()){
  const bad=structuredClone(data);mutate(bad);
  let rejected=false;try{audit(bad);}catch{rejected=true;}need(rejected,'accepted mutation '+i);
}
console.log(JSON.stringify({summary,mutationControls:mutations.length,compilerExecution:false,remoteAuthentication:false}));
