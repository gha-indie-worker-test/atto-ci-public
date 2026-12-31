// Finite SC reference: two independent 2-byte records, at most one physical operation per descriptor.
// Zero/partial/full completion, seal and abort. No OS syscall, weak-memory or unbounded progress proof.
function verify(){
 const record=()=>({mode:"open",offset:0,charge:2,inflight:false,receipt:"pending"});
 const initial=[record(),record()];
 function explore(mutant=""){
  const key=JSON.stringify,copy=s=>JSON.parse(key(s));
  const todo=[initial],seen=new Set([key(initial)]),prev=new Map();
  let edges=0,terminal=0,abortedWithDebt=0,peerDeliveredWithDebt=0;
  function add(s,n,i,event){
   edges++;
   const fail=reason=>{let trace=[`${i}:${event}`],k=key(s);while(prev.has(k)){const p=prev.get(k);trace.push(p.event);k=p.from;}const e=Error(reason);e.trace=trace.reverse();throw e};
   if(key(s[1-i])!==key(n[1-i]))fail("foreign descriptor changed");
   const a=s[i],b=n[i];
   if(b.offset<a.offset||b.offset>2)fail("partial-write offset regressed or exceeded");
   if(b.inflight&&b.charge!==2)fail("physical operation lost buffer charge");
   if(b.receipt==="ok"&&b.offset!==2)fail("partial delivery reported success");
   if(a.receipt!=="pending"&&a.receipt!==b.receipt)fail("terminal receipt changed");
   if(b.mode==="aborted"&&b.receipt==="pending")fail("abort did not settle receipt");
   if(a.mode==="aborted"&&!a.inflight&&b.inflight)fail("submitted after abort");
   if(b.charge===0&&b.receipt==="pending")fail("unsettled record lost charge");
   if(b.charge!==0&&b.charge!==2)fail("partial physical charge");
   const k=key(n);if(!seen.has(k)){seen.add(k);prev.set(k,{from:key(s),event:`${i}:${event}`});todo.push(n)}
  }
  for(let j=0;j<todo.length;j++){
   const s=todo[j];let before=edges;
   if(s.some(x=>x.mode==="aborted"&&x.inflight))abortedWithDebt++;
   if(s.some((x,i)=>x.mode==="aborted"&&x.inflight&&s[1-i].receipt==="ok"))peerDeliveredWithDebt++;
   for(let i=0;i<2;i++){
    const a=s[i];
    if(a.mode==="open"){const n=copy(s);n[i].mode="sealed";add(s,n,i,"seal")}
    if(a.mode!=="aborted"&&a.receipt==="pending"){
     const n=copy(s),b=n[i];b.mode="aborted";b.receipt="failed";
     if(!b.inflight||mutant==="premature-release")b.charge=0;
     add(s,n,i,"abort");
    }
    if(!a.inflight&&a.receipt==="pending"&&a.offset<2||mutant==="submit-after-abort"&&a.mode==="aborted"&&!a.inflight&&a.offset<2){
     const n=copy(s);n[i].inflight=true;if(mutant==="submit-after-abort"&&a.mode==="aborted")n[i].charge=2;add(s,n,i,"submit remaining chunk");
    }
    if(a.inflight){
     for(const bytes of [0,1,2-a.offset].filter((x,k,l)=>l.indexOf(x)===k)){
      if(bytes>2-a.offset)continue;
      const n=copy(s),b=n[i];b.inflight=false;
      b.offset=mutant==="restart-offset"?bytes:a.offset+bytes;
      if(b.mode==="aborted"){b.charge=0}
      else if(b.offset===2||mutant==="early-success"&&bytes>0){b.receipt="ok";b.charge=0}
      add(s,n,i,`complete ${bytes} bytes`);
     }
     // A completion carrying the other descriptor's identity is a no-op.
     const n=copy(s);
     if(mutant==="foreign-completion"){n[1-i].offset=1;}
     add(s,n,i,"foreign completion rejected");
    }
   }
   if(edges===before){if(!s.every(x=>x.mode!=="open"&&x.receipt!=="pending"&&!x.inflight&&x.charge===0))throw Error("nonterminal dead end");terminal++;}
  }
  if(!terminal||!abortedWithDebt||!peerDeliveredWithDebt)throw Error("vacuous coverage");
  return {states:seen.size,edges,terminal,abortedWithDebt,peerDeliveredWithDebt};
 }
 const baseline=explore(),mutants={};
 for(const m of ["premature-release","restart-offset","early-success","foreign-completion","submit-after-abort"]){
  let caught=false;try{explore(m)}catch(e){if(!e.trace)throw e;mutants[m]={reason:e.message,trace:e.trace};caught=true}
  if(!caught)throw Error("mutant survived "+m);
 }
 return {baseline,mutants};
}
console.log(JSON.stringify(verify()));
