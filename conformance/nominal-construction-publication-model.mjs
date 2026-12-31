// Bounded actor construction cancellation/publication interleavings.
// Atomic abstract actions, no real concurrent scheduler, memory ordering, or compiler refinement.
// Run: node conformance/nominal-construction-publication-model.mjs
function checkConcurrentConstruction(){
 // Two competing operations (commit/cancel), one reader and two resource reservations.
 // All actions atomic at abstraction boundary; no actual memory-model or scheduler proof.
 const init={phase:"empty",fields:0,mailbox:false,quota:false,registry:false,ready:false,published:false,dispatches:0,rollback:false,commit:false,cancel:false};
 function next(s,mutant){
  const a=[];const push=(label,patch)=>a.push([label,{...s,...patch}]);
  if(s.phase==="empty"&&!s.cancel)push("reserve",{phase:"building",mailbox:true,quota:true});
  if(s.phase==="building"){
   if(!(s.fields&1))push("init field 0",{fields:s.fields|1});
   if(!(s.fields&2))push("init field 1",{fields:s.fields|2});
   if(s.fields===3)push("validate",{phase:"validated"});
   if(mutant==="early-register")push("register early",{registry:true});
  }
  if(s.phase==="validated"&&!s.cancel)push("commit publication",{phase:"live",registry:true,ready:true,published:true,commit:true});
  if(!s.cancel&&!s.commit&&["empty","building","validated"].includes(s.phase))
   push("cancel wins",{phase:"rolling",cancel:true,rollback:true});
  if(mutant==="commit-after-cancel"&&s.phase==="rolling"&&s.fields===3)
   push("stale commit",{phase:"live",registry:true,published:true,ready:true,commit:true});
  if(s.phase==="rolling"){
   if(s.fields&2)push("drop field 1",{fields:s.fields&~2});
   else if(s.fields&1)push("drop field 0",{fields:s.fields&~1});
   else if(s.mailbox)push("release mailbox",{mailbox:false});
   else if(s.quota)push("release quota",{quota:false});
   else push("finish rollback",{phase:"failed",rollback:false});
   if(mutant==="early-refund"&&s.quota)push("refund early",{quota:false});
  }
  if(s.registry&&s.ready&&s.dispatches===0)push("dispatch",{dispatches:1});
  if(mutant==="dispatch-before-ready"&&s.mailbox&&s.dispatches===0)push("dispatch unready",{dispatches:1});
  return a;
 }
 function violation(s){
  if(s.cancel&&s.commit)return "both admission outcomes won";
  if((s.registry||s.ready||s.published||s.dispatches>0)&&(!s.commit||s.phase!=="live"||s.fields!==3||!s.mailbox||!s.quota||s.cancel))return "visible actor before complete successful admission";
  if(!s.quota&&(s.mailbox||s.fields!==0))return "quota released while resources remain";
  if(s.phase==="failed"&&(s.quota||s.mailbox||s.fields||s.registry||s.ready||s.published||s.dispatches||!s.cancel))return "rollback incomplete";
  if(s.phase==="live"&&!(s.registry&&s.ready&&s.published&&s.commit))return "publication not atomic";
  return null;
 }
 function run(m){
  const q=[[init,[]]],seen=new Set();let edges=0,live=0,failed=0;
  for(let i=0;i<q.length;i++){
   const [s,trace]=q[i],key=JSON.stringify(s);
   if(seen.has(key))continue;seen.add(key);
   const v=violation(s);if(v)return {violation:v,trace};
   if(s.phase==="live")live++;if(s.phase==="failed")failed++;
   const ns=next(s,m);if(!ns.length&&!["live","failed"].includes(s.phase))throw Error("stuck nonterminal");
   for(const [label,t] of ns){edges++;q.push([t,[...trace,label]]);}
  }
  return {states:seen.size,edges,live,failed};
 }
 const baseline=run("");if(baseline.violation||!baseline.live||!baseline.failed)throw Error("invalid baseline");
 const controls={};for(const m of ["early-register","commit-after-cancel","early-refund","dispatch-before-ready"]){const r=run(m);if(!r.violation)throw Error("surviving mutant "+m);controls[m]=r;}
 return {baseline,controls};
}
console.log(JSON.stringify(checkConcurrentConstruction(),null,2));
