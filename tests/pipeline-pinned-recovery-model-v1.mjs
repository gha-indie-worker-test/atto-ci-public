// Bounded pinned-recovery lifetime model. No production scheduler/guest receipt.
// Run: node tests/pipeline-pinned-recovery-model-v1.mjs
function verifyPinnedRecovery() {
 // Finite interleaving model: two recovery registrations, one deferral, one child loan,
 // one optional cancellation, and one asynchronous callback completion per registration.
 // Atomic steps are assumptions, not claims about implementation or memory ordering.
 const initial={phase:"search",cause:"throw",catch:null,child:true,defer:0,pins:[true,true],calls:[0,0],done:[false,false],cursor:1,active:-1,ticket:0,cancel:false,retired:false,terminal:null};
 function edges(s,mut){
  const out=[];
  const add=(name,d)=>out.push([name,{...s,...d}]);
  const set=(a,i,v)=>a.map((x,j)=>j===i?v:x);
  if(s.retired)return out;
  if(s.child)add("child quiescent",{child:false});
  if(!s.cancel&&s.phase!=="publish"){
   // A cancellation arriving during recovery changes the pending terminal cause,
   // but cannot revoke the running callback's storage until completion.
   add("cancel",{cancel:true,cause:"cancel",...(mut==="drop-active"&&s.active>=0?{pins:set(s.pins,s.active,false)}:{})});
  }
  if(s.phase==="search"){
   if(s.catch===null){add("matching catch",{catch:true,phase:"cleanup"});add("no catch",{catch:false,phase:"cleanup"});}
   if(mut==="eager")add("early callback",{active:1,calls:[0,1],phase:"wait",ticket:1});
  }
  if(s.phase==="cleanup"&&!s.child){
   if(s.defer===0)add("defer",{defer:1});
   if(s.defer===1)add("cleanup complete",{phase:"dispatch"});
  }
  if(s.phase==="dispatch"){
   const eligible=s.cause==="throw"&&s.catch===false;
   if(s.cursor>=0){
    const i=s.cursor;
    if(eligible||mut==="cancel-recover"&&s.cancel){
     add("invoke "+i,{active:i,calls:set(s.calls,i,s.calls[i]+1),phase:"wait",ticket:s.ticket+1,...(mut==="drop-before-call"?{pins:set(s.pins,i,false)}:{})});
    }else add("discard "+i,{pins:set(s.pins,i,false),cursor:i-1});
   }else add("choose terminal",{phase:"publish",terminal:s.cancel?"cancel":s.catch?"catch":s.terminal??"escape"});
  }
  if(s.phase==="wait"){
   const i=s.active;
   for(const choice of ["delegate","consume"]){
    const consume=choice==="consume"&&!s.cancel;
    add("complete "+i+" "+choice,{active:-1,done:set(s.done,i,true),pins:set(s.pins,i,false),cursor:i-1,phase:consume?"discard":"dispatch",terminal:consume?"recovered":null});
   }
   if(mut==="replay")add("duplicate callback "+i,{calls:set(s.calls,i,s.calls[i]+1)});
   if(mut==="early-retire")add("retire during callback",{retired:true,phase:"retired"});
  }
  if(s.phase==="discard"){
   if(s.cursor>=0)add("discard older "+s.cursor,{pins:set(s.pins,s.cursor,false),cursor:s.cursor-1});
   else add("choose recovered terminal",{phase:"publish",terminal:s.cancel?"cancel":"recovered"});
  }
  if(s.phase==="publish")add("retire",{retired:true,phase:"retired"});
  return out;
 }
 function violation(s){
  if(s.calls.some(x=>x>1))return "duplicate recovery invocation";
  if(s.active>=0&&(!s.pins[s.active]||s.done[s.active]))return "active callback lost its capture";
  if(s.active>=0&&(s.defer!==1||s.child||s.catch!==false))return "callback before cleanup or catch search";
  if(s.cancel&&s.active>=0&&s.cause!=="cancel")return "cancellation lost";
  if(s.phase==="publish"&&s.cancel&&s.terminal!=="cancel")return "cancellation converted to success";
  if(s.catch===true&&s.calls.some(Boolean))return "ordinary catch preempted";
  if(s.retired&&(s.child||s.active!==-1||s.pins.some(Boolean)||s.defer!==1||!s.terminal))return "retired live frame";
  for(let i=0;i<2;i++)if(s.calls[i]&&s.active!==i&&!s.done[i])return "lost completion";
  if(s.calls[0]&&!s.done[1])return "LIFO recovery violated";
  return null;
 }
 function explore(mut){
  const q=[[initial,[]]],seen=new Set(),terminals=new Set();let transitions=0,at=0;
  while(at<q.length){
   const [s,trace]=q[at++],key=JSON.stringify(s);
   if(seen.has(key))continue;seen.add(key);
   const v=violation(s);if(v)return {states:seen.size,transitions,violation:v,trace};
   const es=edges(s,mut);transitions+=es.length;
   if(!es.length){if(!s.retired)throw Error("deadlock "+key);terminals.add(s.terminal);}
   for(const [a,t] of es){
    // Cancellation may arrive during an already active callback, but may not start one.
    if(a.startsWith("invoke")&&s.cancel)return {states:seen.size,transitions,violation:"recovery started after cancellation",trace:[...trace,a]};
    q.push([t,[...trace,a]]);
   }
  }
  if(terminals.size!==4)throw Error("missing terminal outcome");
  return {states:seen.size,transitions,terminals:[...terminals].sort(),violation:null};
 }
 const baseline=explore("");if(baseline.violation)throw Error(JSON.stringify(baseline));
 const mutants={};
 for(const m of ["eager","drop-active","drop-before-call","cancel-recover","replay","early-retire"]){mutants[m]=explore(m);if(!mutants[m].violation)throw Error("undetected "+m);}
 return {baseline,mutants};
}
console.log(JSON.stringify(verifyPinnedRecovery(),null,2));
