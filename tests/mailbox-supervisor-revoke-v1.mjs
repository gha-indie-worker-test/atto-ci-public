// Abstract writer-quiescence model.
function verify(){
 const M=3,initial={p:"free",g:0,pending:false,writer:false};
 const key=JSON.stringify,assert=(x,m)=>{if(!x)throw Error(m)};
 const actions=[{op:"reserve"},{op:"drain"}];for(let g=0;g<=M;g++)for(const op of ["begin","revoke","finish"])actions.push({op,g});
 function step(s,a,mut=""){
  const t={...s};
  switch(a.op){
   case "reserve":if(s.p!=="free")return null;t.p="reserved";break;
   case "begin":if(s.p!=="reserved"||(a.g!==s.g&&mut!=="stale-begin"))return null;t.p="writing";t.writer=true;break;
   case "revoke":if(a.g!==s.g)return null;if(s.p==="reserved")t.p="cancelled";else if(s.p==="writing"){t.pending=true;if(mut==="early-revoke")t.p="cancelled";}else return null;break;
   case "finish":if(s.p!=="writing"||a.g!==s.g)return null;t.writer=false;t.p=s.pending&&mut!=="ignore-request"?"cancelled":"ready";break;
   case "drain":if(s.p!=="ready"&&s.p!=="cancelled")return null;t.pending=false;if(s.g===M){if(mut==="wrap"){t.g=0;t.p="free";}else t.p="sealed";}else{t.g++;t.p="free";}break;
  }
  return t;
 }
 const seen=new Set([key(initial)]),q=[initial];let checks=0,accepted=0,pending=0,stale=0;const mutants={"early-revoke":0,"ignore-request":0,"wrap":0,"stale-begin":0};
 for(let i=0;i<q.length;i++){
  const s=q[i];for(const a of actions){
   const n=step(s,a);checks++;
   if(a.g!==undefined&&a.g!==s.g){stale++;assert(!n,"stale authority");}
   if(s.writer&&(a.op==="drain"||a.op==="reserve")){pending++;assert(!n,"reuse while writing");}
   if(n){accepted++;assert(n.writer===(n.p==="writing"),"writer authority");assert(n.g>=s.g&&n.g<=M,"generation");if(s.p==="sealed")throw Error("resurrection");if(s.pending&&a.op==="finish")assert(n.p==="cancelled","ack must cancel");if(s.writer&&a.op!=="finish")assert(n.writer&&n.p==="writing","revocation cannot settle active writer");const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
   for(const m of Object.keys(mutants))if(key(step(s,a,m))!==key(n))mutants[m]++;
  }
 }
 assert(Object.values(mutants).every(x=>x>0),"negative controls");
 return {states:seen.size,checks,accepted,pending,stale,mutants,scope:"single-slot atomic reference; no unconditional liveness or C refinement"};
}
console.log(JSON.stringify(verify()));
