import test from 'node:test';
import {readFileSync} from 'node:fs';
function validate(x,registry){
 if(x.schema_version!==1||x.contract!==registry.contract||x.classification!=="host_only"||x.guest_status!=="not_executed")throw Error("no host-to-guest promotion");
 if(!Object.values(registry.backend_evidence).every(v=>v==="not_executed"))throw Error("registry evidence changed; reconcile separately");
 if(!Array.isArray(x.receipts)||x.receipts.length!==5)throw Error("missing evidence");
 const expected=new Set(["js:scope","js:pump","js:one_shot_disposition","llvm:atomic_transfer","abstract:zero_capacity_rendezvous"]);
 for(const r of x.receipts){
  if(!expected.delete(r.backend+":"+r.kind))throw Error("duplicate or unknown receipt");
  if(!Number.isInteger(r.pr)||r.pr<=0||!(/^[0-9a-f]{40}$/).test(r.head)||!(/^[0-9a-f]{40}$/).test(r.merge)||!r.execution||!r.limitations)throw Error("invalid receipt");
  if(r.guest_status!==undefined||r.ci_pass!==undefined)throw Error("unexpected promotion");
  if(r.source_blob!==undefined&&(!(/^[0-9a-f]{40}$/).test(r.source_blob)||!(/^[0-9a-f]{40}$/).test(r.test_blob)))throw Error("invalid local blob evidence");
 }
 if(expected.size)throw Error("missing receipt");
 return true;
}
function mutations(e,r){const mut=[x=>x.guest_status="passed",x=>x.classification="guest",x=>x.receipts.pop(),x=>x.receipts[1].head="bad",x=>x.receipts[2].ci_pass=true,x=>x.receipts[0].kind="pump"];let count=0;for(const m of mut){const x=JSON.parse(JSON.stringify(e));m(x);try{validate(x,r);}catch{count++;continue;}throw Error("mutation survived");}return count;}
test('host receipts remain distinct from guest evidence',()=>{const e=JSON.parse(readFileSync(new URL('../contracts/nb-bang-host-evidence-v1.json',import.meta.url),'utf8'));const r=JSON.parse(readFileSync(new URL('../contracts/nb-bang-async-disposition-v1.json',import.meta.url),'utf8'));if(!validate(e,r)||mutations(e,r)!==6)throw Error('validation failed');});
