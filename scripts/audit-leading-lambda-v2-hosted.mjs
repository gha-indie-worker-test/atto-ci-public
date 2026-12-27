// Audit pinned V2 receipt bytes and recompute outcomes. Not fresh execution.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
function audit(manifest,inventory,receipts,manifestSha,sourceHash){
  const need=(v,msg)=>{if(!v)throw Error(msg)};
  const hex40=v=>typeof v==="string"&&/^[0-9a-f]{40}$/.test(v);
  const hex64=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
  need(manifest.schema==="leading-lambda-result-heads-v2-extension"&&inventory.schema==="leading-lambda-v2-hosted-inventory-v1","schema");
  need(hex64(manifestSha)&&manifestSha===inventory.manifestSha256,"manifest identity");
  const expected=new Map();
  for(const pair of manifest.pairs)for(const f of pair.fixtures){
    need(!expected.has(f.id),"duplicate fixture");
    expected.set(f.id,{expected:pair.expected,source:f.source});
  }
  const all=new Set(manifest.backends),routes=Object.keys(inventory.routes);
  need(all.size===manifest.backends.length&&expected.size===24,"manifest dimensions");
  need(routes.length===Object.keys(receipts).length,"receipt inventory");
  const partition=[...routes,...inventory.pending];
  need(partition.length===all.size&&new Set(partition).size===all.size&&partition.every(r=>all.has(r)),"route partition");
  const jobs=new Set();let matched=0,returns=0,traps=0,rejections=0;
  for(const route of routes){
    const pinned=inventory.routes[route],receipt=receipts[route],r=receipt?.data;
    need(r&&hex40(receipt.blob)&&receipt.blob===pinned.blob,"receipt blob "+route);
    need(r.schema==="leading-lambda-result-heads-v2-"+route+"-receipt","receipt schema");
    need(hex40(r.head)&&hex40(r.tree)&&r.head===pinned.head&&r.tree===pinned.tree&&r.route===pinned.route,"compiler route identity");
    need(r.manifestSha256===manifestSha,"receipt manifest identity");
    if(route==="wasm"){
      need(hex40(r.wasmHead)&&hex40(r.wasmTree)&&r.wasmHead===pinned.wasmHead&&r.wasmTree===pinned.wasmTree,"Wasm adapter identity");
      if(inventory.routes.llvm)need(r.head===inventory.routes.llvm.head&&r.tree===inventory.routes.llvm.tree,"shared LLVM frontend identity");
    }
    if(route==="llvm")need(r.route==="LLVM native full-width guest entry (adapted OS wrapper)","native probe scope");
    const p=r.provenance;
    need(JSON.stringify(p)===JSON.stringify(pinned.provenance)&&p.repository==="sagitta-stack/atto-ci"&&hex40(p.corpusHead)&&hex40(p.workflowHead),"provenance identity");
    need(Number.isSafeInteger(p.runId)&&p.runId>0&&Number.isSafeInteger(p.jobId)&&p.jobId>0&&p.url===`https://github.com/${p.repository}/actions/runs/${p.runId}/job/${p.jobId}`,"job URL");
    need(!jobs.has(p.jobId),"duplicate job");jobs.add(p.jobId);
    need(r.rows.length===expected.size,"row count");
    const ids=new Set();
    for(const row of r.rows){
      const e=expected.get(row.id);
      need(e&&!ids.has(row.id),"row identity");ids.add(row.id);
      need(hex64(row.sourceSha256)&&row.sourceSha256===sourceHash(e.source),"source identity");
      need(JSON.stringify(row.expected)===JSON.stringify(e.expected),"expected identity");
      need(row.matches===true&&Object.entries(e.expected).every(([k,v])=>row.observed[k]===v),"outcome mismatch");
      if(e.expected.compile==="reject"){
        need(row.observed.guest_artifact===false&&!Object.hasOwn(row.observed,"artifactSha256"),"rejection artifact");rejections++;
      }else{
        if(route!=="java")need(hex64(row.observed.artifactSha256),"artifact identity");
        if(route==="forge"||route==="llvm"){
          need(row.variants?.length===2&&row.variants.map(x=>x.optimization).join(",")==="0,2"&&row.variants.every(x=>hex64(x.executableSha256)),"optimization variants");
        }
        if(e.expected.outcome==="return")returns++;else traps++;
      }
      matched++;
    }
    need(r.matches===expected.size,"aggregate route count");
  }
  const summary={qualifiedRoutes:routes.length,matched,returns,traps,rejections,totalTargets:expected.size*all.size};
  need(Object.keys(summary).every(k=>summary[k]===inventory.summary[k]),"summary");
  return summary;
}
const dir=join(dirname(dirname(fileURLToPath(import.meta.url))),'fixtures/leading-lambda-result-heads-v2');
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const mb=readFileSync(join(dir,'manifest.json'));
const manifest=JSON.parse(mb),inventory=JSON.parse(readFileSync(join(dir,'hosted-inventory.json'))),receipts={};
for(const route of Object.keys(inventory.routes)){
 if(!manifest.backends.includes(route))throw Error('unknown route');
 const bytes=readFileSync(join(dir,route+'-hosted-receipt.json'));
 receipts[route]={data:JSON.parse(bytes),blob:blob(bytes)};
}
const report=audit(manifest,inventory,receipts,hash(mb),hash);
const mutations=[(i,r)=>{delete i.routes.js; delete r.js;},
(i,r)=>i.pending.push("js"),
(i,r)=>r.js.data.rows.pop(),
(i,r)=>r.js.data.rows[0].sourceSha256="0".repeat(64),
(i,r)=>r.js.data.rows[0].observed.value="41",
(i,r)=>r.net.data.rows[1]=r.net.data.rows[0],
(i,r)=>r.forge.data.rows[0].variants.pop(),
(i,r)=>r.java.data.matches--,
(i,r)=>i.summary.matched++,
(i,r)=>r.rs.blob="0".repeat(40),
(i,r)=>r.cranelift.data.tree="0".repeat(40),
(i,r)=>r.js.data.provenance.jobId=0,
(i,r)=>r.wasm.data.wasmTree="0".repeat(40),
(i,r)=>{r.wasm.data.head=i.routes.wasm.head="0".repeat(40);},
(i,r)=>{r.llvm.data.route=i.routes.llvm.route="unadapted native OS exit";}];
let rejected=0;for(const mut of mutations){const i=JSON.parse(JSON.stringify(inventory)),r=JSON.parse(JSON.stringify(receipts));mut(i,r);try{audit(manifest,i,r,hash(mb),hash)}catch{rejected++;}}
if(rejected!==mutations.length)throw Error('mutation escaped');
console.log(JSON.stringify({report,mutationRejects:rejected,compilerExecution:false}));
