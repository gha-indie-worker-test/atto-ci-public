// Native wait selection and JS delivery are distinct; cancellation may win between them.
// This witnesses a refinement gap versus notification-linearized guest semantics.
function checkNativeDelivery(mutant="none"){
 const init={g:0,active:false,native:"none",outcome:"none",history:[],retired:0};
 const key=JSON.stringify,q=[{s:init,p:-1,op:"start"}],seen=new Set([key(init)]);
 let edges=0,lateCancel=0,losingDeliver=0,stale=0,exhausted=0;
 for(let k=0;k<q.length;k++){
  const s=q[k].s, next=[];
  const add=(op,fn)=>{const t=JSON.parse(key(s));fn(t);next.push([op,t]);};
  if(!s.active&&s.g<2||mutant==="reuse"&&s.active&&s.outcome!=="none"&&s.g<2)add("begin",t=>{t.g++;t.active=true;t.native="registered";t.outcome="none";});
  if(!s.active&&s.g===2)add("exhausted",()=>{});
  if(s.active&&s.native==="registered")for(const n of ["notified","timeout"])add("native "+n,t=>{t.native=n;});
  for(let g=1;g<=s.g;g++)add("cancel "+g,t=>{
   if(t.active&&(g===t.g||mutant==="stale")&&t.outcome==="none"){t.outcome="cancelled";t.history.push([t.g,t.outcome]);if(mutant==="early_retire"){t.active=false;t.retired++;}}
  });
  if(s.active&&["notified","timeout"].includes(s.native))add("deliver",t=>{
   if(t.outcome==="none"||mutant==="overwrite"){t.outcome=t.native;t.history.push([t.g,t.outcome]);}
   t.active=false;t.native="none";t.retired++;
  });
  for(const [op,t] of next){
   edges++;let bad=null;
   if(op==="begin"&&(s.active||s.retired!==s.g))bad="reuse before native acknowledgement";
   if(op.startsWith("cancel ")){
    const g=+op.slice(7);
    if(g!==s.g){stale++;if(key(t)!==key(s))bad="stale ticket mutated active wait";}
    if(g===s.g&&s.native==="notified"&&s.outcome==="none"&&t.outcome==="cancelled")lateCancel++;
   }
   if(op==="deliver"&&s.outcome==="cancelled"){losingDeliver++;if(t.outcome!==s.outcome)bad="native delivery rewrote cancellation";}
   if(op==="exhausted")exhausted++;
   if(t.retired!==t.g-Number(t.active))bad="retirement conservation";
   if(!t.active&&t.native!=="none")bad="live native registration falsely retired";
   if(new Set(t.history.map(x=>x[0])).size!==t.history.length)bad="duplicate logical outcome";
   if(key(t.history.slice(0,s.history.length))!==key(s.history))bad="winner changed";
   if(bad){let trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return{mutant,bad,states:q.length,edges,trace:trace.reverse()};}
   let id=key(t);if(!seen.has(id)){seen.add(id);q.push({s:t,p:k,op});}
  }
 }
 return {mutant,states:q.length,edges,lateCancel,losingDeliver,stale,exhausted};
}
function verify(){
 const result=checkNativeDelivery();
 if(result.bad||!result.lateCancel||!result.losingDeliver||!result.stale||!result.exhausted)throw Error(JSON.stringify(result));
 const controls=["reuse","stale","early_retire","overwrite"].map(checkNativeDelivery);
 if(controls.some(x=>!x.bad))throw Error("negative control survived");
 return {result,controls,scope:"finite native-registration/delivery adapter model, not scheduler refinement"};
}
console.log(JSON.stringify(verify()));
