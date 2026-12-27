// Validates historical receipt consistency, not provenance or compiler execution.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
function audit(manifest, receipt, manifestBlob) {
  const need=(ok,msg)=>{if(!ok)throw new Error(msg);};
  const sha=v=>typeof v==="string"&&/^[0-9a-f]{40}$/.test(v);
  need(manifest.schema==="leading-lambda-result-heads-v1","manifest schema");
  need(receipt.schema==="leading-lambda-result-heads-execution-v1","receipt schema");
  need(sha(receipt.corpusHead)&&sha(manifestBlob),"corpus identity");
  need(receipt.execution==="local","unsupported receipt provenance");
  need(Array.isArray(manifest.backends)&&new Set(manifest.backends).size===manifest.backends.length,"backend inventory");
  need(Array.isArray(manifest.fixtures)&&manifest.fixtures.length>0,"fixture inventory");
  const targets=new Map();
  for(const f of manifest.fixtures){
    need(typeof f.id==="string"&&/^[a-z][a-z0-9-]*$/.test(f.id)&&!targets.has(f.id),"duplicate/invalid fixture id");
    need(f.path==="fixtures/leading-lambda-result-heads-v1/"+f.id+".atto"&&sha(f.git_blob),"fixture identity "+f.id);
    need((f.expected.compile==="accept"&&Number.isSafeInteger(f.expected.guest_exit))||(f.expected.compile==="reject"&&f.expected.guest_artifact===false),"invalid target "+f.id);
    targets.set(f.id,f);
  }
  need(Array.isArray(receipt.receipts)&&Array.isArray(receipt.backendsNotExecuted),"receipt inventory");
  const seen=new Set(), summary=[];
  const routes={java:"JVM guest",rs:"Rust-generated Wasm guest",js:"generated Node ESM"};
  for(const b of receipt.receipts){
    need(manifest.backends.includes(b.backend)&&!seen.has(b.backend),"unknown/duplicate backend");
    seen.add(b.backend);
    need(sha(b.head)&&sha(b.tree)&&b.manifestBlob===manifestBlob,"compiler/manifest identity "+b.backend);
    need(Object.hasOwn(routes,b.backend)&&b.route===routes[b.backend],"wrong execution route "+b.backend);
    need(Array.isArray(b.rows)&&b.rows.length===targets.size,"incomplete row inventory "+b.backend);
    const ids=new Set();let positive=0,negative=0,positiveTargets=0,negativeTargets=0;
    for(const row of b.rows){
      const f=targets.get(row.id);
      need(f&&!ids.has(row.id)&&row.fixtureBlob===f.git_blob,"wrong/duplicate row "+row.id);
      ids.add(row.id);
      need(row.outcome==="run"||row.outcome==="reject","invalid observed outcome "+row.id);
      need(row.outcome==="run"?Number.isSafeInteger(row.exit):!Object.hasOwn(row,"exit"),"invalid exit evidence "+row.id);
      const expected=f.expected.compile==="accept";
      const matches=expected?row.outcome==="run"&&row.exit===f.expected.guest_exit:row.outcome==="reject";
      need(row.matches===matches,"inconsistent match flag "+row.id);
      if(expected){positiveTargets++;if(matches)positive++;}
      else{negativeTargets++;if(matches)negative++;}
    }
    need(b.matches===positive+negative,"incorrect aggregate "+b.backend);
    summary.push({backend:b.backend,positive,positiveTargets,negative,negativeTargets,scope:"recorded-local-outcomes-only"});
  }
  for(const b of receipt.backendsNotExecuted){
    need(manifest.backends.includes(b)&&!seen.has(b),"overlapping/unknown unexecuted backend "+b);
    seen.add(b);summary.push({backend:b,scope:"no-local-receipt"});
  }
  need(seen.size===manifest.backends.length,"missing backend");
  return summary;
}
function mutationChecks(manifest, receipt, blob, validate) {
  const edits=[
    x=>x.receipts.push(x.receipts[0]),
    x=>x.receipts[0].rows.pop(),
    x=>x.receipts[0].rows[1]=x.receipts[0].rows[0],
    x=>x.receipts[0].rows[0].fixtureBlob="0".repeat(40),
    x=>x.receipts[0].rows[0].exit=41,
    x=>x.receipts[0].rows[0].matches=false,
    x=>x.receipts[0].matches--,
    x=>x.receipts[0].manifestBlob="0".repeat(40),
    x=>x.backendsNotExecuted.push(x.receipts[0].backend),
    x=>x.backendsNotExecuted.pop(),
    x=>x.receipts[0].route="native AOT",
    x=>x.receipts[0].head="unknown",
    x=>x.receipts[0].rows.find(y=>y.outcome==="reject").exit=42,
    x=>x.receipts[0].rows[0].outcome="not-executed"
  ];
  for(const [i,edit] of edits.entries()){
    const copy=JSON.parse(JSON.stringify(receipt));edit(copy);
    let rejected=false;try{validate(manifest,copy,blob);}catch{rejected=true;}
    if(!rejected)throw new Error("mutation accepted "+i);
  }
  return edits.length;
}
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const corpus=join(root,'fixtures/leading-lambda-result-heads-v1');
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const mb=readFileSync(join(corpus,'manifest.json'));
const manifest=JSON.parse(mb), receipt=JSON.parse(readFileSync(join(corpus,'executed-receipts.json')));
const manifestBlob=gitBlob(mb);
const summary=audit(manifest,receipt,manifestBlob);
for(const f of manifest.fixtures){if(gitBlob(readFileSync(join(root,f.path)))!==f.git_blob)throw new Error('fixture bytes changed '+f.id);}
console.log(JSON.stringify({schema:'leading-lambda-receipt-audit-v1',summary,mutationControls:mutationChecks(manifest,receipt,manifestBlob,audit),compilerExecution:false}));
