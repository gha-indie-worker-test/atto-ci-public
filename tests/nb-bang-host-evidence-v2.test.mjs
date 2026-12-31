import test from 'node:test';
import {readFileSync} from 'node:fs';
function validate(x,r,prior){
 const require=(b,m)=>{if(!b)throw Error(m)};
 require(x.schema_version===2&&x.contract===r.contract&&prior.contract===r.contract&&x.previous==="contracts/nb-bang-host-evidence-v1.json","contract mismatch");
 require(x.classification==="host_only"&&x.guest_status==="not_executed"&&prior.classification==="host_only","host/guest classification");
 require(Object.keys(r.backend_evidence).length===14&&Object.values(r.backend_evidence).every(v=>v==="not_executed"),"guest registry changed");
 const expected={"scope_cancellation":["atto-lang/atto-source.js",1267],"channel_scope_cancellation":["atto-lang/atto-source.js",1268],"root_abort":["atto-lang/atto-source.js",1271],"cancellation_fence":["atto-lang/atto-formal-verification",93]};
 require(Array.isArray(x.receipts)&&x.receipts.length===4,"receipt count");
 const seen=new Set();
 for(const a of x.receipts){
   const k=expected[a.kind];
   require(k&&k[0]===a.repository&&k[1]===a.pr&&!seen.has(a.kind),"unrecognized/duplicate receipt");
   seen.add(a.kind);
   require(/^[0-9a-f]{40}$/.test(a.head)&&/^[0-9a-f]{40}$/.test(a.merge)&&a.head!==a.merge,"invalid immutable revisions");
   require(typeof a.limitations==="string"&&a.limitations.length>0&&!Object.hasOwn(a,"ci_pass")&&!Object.hasOwn(a,"guest_status"),"unsupported certification");
   if(a.kind==="cancellation_fence")require(a.execution==="javascript_sandbox"&&a.states===625&&a.edges===1601&&a.mutations_rejected===4,"invalid bounded model result");
   else if(a.kind==="scope_cancellation")require(a.execution==="javascript_sandbox"&&a.test_groups===7,"invalid scope result");
   else require(a.execution==="local_node_22.16.0"&&a.new_tests===(a.kind==="root_abort"?5:4)&&a.focused_tests===(a.kind==="root_abort"?35:30),"invalid runtime test receipt");
 }
 return true;
}
function negatives(e,r,p){
 const cases=[x=>x.guest_status="passed",x=>x.receipts[0].head="wrong",x=>x.receipts[1].merge=x.receipts[1].head,x=>x.receipts[2].focused_tests=0,x=>x.receipts[3].mutations_rejected=0,x=>x.receipts[0].ci_pass=true,x=>x.receipts.pop(),x=>x.receipts[1]=x.receipts[0],x=>x.receipts[2].repository="atto-lang/atto-source.llvm"];
 let count=0;
 for(const mutate of cases){const copy=JSON.parse(JSON.stringify(e));mutate(copy);let failed=false;try{validate(copy,r,p)}catch{failed=true;}if(!failed)throw Error("mutation survived");count++;}
 return count;
}
test('cancellation evidence remains host-only and revision-specific',()=>{const read=name=>JSON.parse(readFileSync(new URL('../contracts/'+name,import.meta.url),'utf8'));const e=read('nb-bang-host-evidence-v2.json'),r=read('nb-bang-async-disposition-v1.json'),p=read('nb-bang-host-evidence-v1.json');if(!validate(e,r,p)||negatives(e,r,p)!==9)throw Error('validation failed');});
