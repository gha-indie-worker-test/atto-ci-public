// Bounded pending-return ownership reference model, not compiler or allocation evidence.
// Run with node tests/pipeline-pending-return-ownership-model-v1.mjs
function verifyPendingReturn() {
 // Finite abstract machine: one result slot, one cleanup, one optional recovery.
 // No real compiler, allocator, scheduler or memory model is represented.
 const outcomes=["return","throw","raise","panic","cancel"];
 const kinds=["scalar","owned","borrow"];
 const cleanups=["none","mutate-local","fail-throw","fail-raise","fail-panic","drop-selected","invalidate-borrow"];
 const ranks={return:0,throw:1,raise:2,panic:3,cancel:4};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function plan(o,k,c,recovery,mut=""){
  const s={terminal:o,value:null,evals:0,cleanup:0,recover:0,rejected:false,resultOwner:"none",released:0,borrowValid:true,originalError:o==="return"?null:"E0"};
  const pending=o==="return";
  if(pending){
   s.evals++;s.value="V0";if(k==="owned")s.resultOwner="pending";
  }
  if(pending&&((k==="owned"&&c==="drop-selected")||(k==="borrow"&&c==="invalidate-borrow"))&&mut!=="allow-invalid"){
   s.rejected=true;return s;
  }
  s.cleanup++;
  if(pending&&c==="mutate-local"&&mut==="late-eval"){s.value="V1";s.evals++;}
  if(pending&&k==="owned"&&c==="drop-selected"){s.resultOwner="none";s.released++;}
  if(pending&&k==="borrow"&&c==="invalidate-borrow")s.borrowValid=false;
  if(c.startsWith("fail-")){
   const e=c.slice(5);if(ranks[e]>ranks[s.terminal]){s.terminal=e;s.originalError=s.originalError??"EC";}
  }
  if(recovery&&(!pending||mut==="recover-return")&&(s.terminal==="throw"||s.terminal==="raise")){
   s.recover++;s.terminal="return";s.value="fallback";
  }
  if(pending&&k==="owned"&&s.resultOwner==="pending"){
   if(s.terminal==="return"){s.resultOwner="caller";if(mut==="double-release")s.released++;}
   else {s.resultOwner="none";if(mut!=="leak")s.released++;}
  }
  if(s.terminal!=="return")s.value=null;
  return s;
 }
 function oracle(o,k,c,recovery){
   const pending=o==="return";
   if(pending&&((k==="owned"&&c==="drop-selected")||(k==="borrow"&&c==="invalidate-borrow")))return {terminal:o,value:"V0",evals:1,cleanup:0,recover:0,rejected:true,resultOwner:k==="owned"?"pending":"none",released:0,borrowValid:true,originalError:null};
   let terminal=o;
   const f=c.startsWith("fail-")?c.substring(5):null;
   if(f&&ranks[f]>ranks[o])terminal=f;
   const recover=Number(!pending&&recovery&&["throw","raise"].includes(terminal));
   if(recover)terminal="return";
   return {terminal,value:terminal==="return"?(pending?"V0":"fallback"):null,evals:Number(pending),cleanup:1,recover,rejected:false,resultOwner:pending&&k==="owned"&&terminal==="return"?"caller":"none",released:Number(pending&&k==="owned"&&terminal!=="return"),borrowValid:true,originalError:pending?(f?"EC":null):"E0"};
 }
 const counts={cases:0,"late-eval":0,"allow-invalid":0,"recover-return":0,"double-release":0,"leak":0};
 for(const o of outcomes)for(const k of kinds)for(const c of cleanups)for(const recovery of [false,true]){
  const expected=oracle(o,k,c,recovery);const got=plan(o,k,c,recovery);
  if(!eq(got,expected))throw Error(JSON.stringify({o,k,c,recovery,got,expected}));
  counts.cases++;
  for(const m of Object.keys(counts).filter(k=>k!=="cases"))if(!eq(plan(o,k,c,recovery,m),expected))counts[m]++;
 }
 if(Object.values(counts).some(n=>n===0))throw Error("undetected negative control");
 return counts;
}
console.log(JSON.stringify(verifyPendingReturn(),null,2));
