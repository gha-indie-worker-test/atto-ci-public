// Independent finite-state reference. Node 22+, no dependencies.
// Events are abstract; not compiler receipts or proof of runtime refinement.
const report = (function orderedModel(){
 const actions=["init0","init1","init2","publish","abort","read","unread","write","unwrite","move","invoke","yield","resume","finish","cancel","retire","drop0","drop1","drop2","close"];
 const start={phase:"build",init:[],drops:[],readers:0,writer:false,owner:1,pin:false,cancel:false};
 const mutations=["fifo-drop","drop-before-retire","double-drop","uninitialized-drop","writer-overlap","move-with-loan","resume-after-cancel","cancel-unpin","close-before-cleanup"];
 function step(s,a,m=""){
  const t={...s,init:[...s.init],drops:[...s.drops]}, live=s.phase==="live", running=s.phase==="running", parked=s.phase==="parked", loan=s.readers>0||s.writer;
  if(a.startsWith("init")){const i=+a.at(-1);if(s.phase!=="build"||s.init.includes(i))return null;t.init.push(i);return t;}
  if(a.startsWith("drop")){
   const i=+a.at(-1);
   if(s.phase!=="cleanup"&&!(m==="drop-before-retire"&&s.phase==="parked"&&s.cancel))return null;
   const remaining=s.init.filter(x=>!s.drops.includes(x));
   const expected=m==="fifo-drop"?remaining[0]:remaining.at(-1);
   if(i!==expected&&!(m==="double-drop"&&s.drops.includes(i))&&!(m==="uninitialized-drop"&&!s.init.includes(i)))return null;
   t.drops.push(i);return t;
  }
  switch(a){
   case "publish": if(s.phase!=="build"||s.init.length!==3)return null;t.phase="live";break;
   case "abort": if(s.phase!=="build")return null;t.phase="cleanup";break;
   case "read": if(!live||s.writer||s.readers===2)return null;t.readers++;break;
   case "unread": if(!s.readers)return null;t.readers--;break;
   case "write": if(!live||s.writer||s.readers&&m!=="writer-overlap")return null;t.writer=true;break;
   case "unwrite": if(!s.writer)return null;t.writer=false;break;
   case "move": if(!live||s.owner!==1||loan&&m!=="move-with-loan")return null;t.owner=2;break;
   case "invoke": if(!live||loan||s.cancel)return null;t.phase="running";t.pin=true;break;
   case "yield": if(!running||s.cancel)return null;t.phase="parked";break;
   case "resume": if(!parked||s.cancel&&m!=="resume-after-cancel")return null;t.phase="running";break;
   case "finish": if(!running||s.cancel)return null;t.phase="live";t.pin=false;break;
   case "cancel": if(s.cancel||loan||!(live||running||parked))return null;t.cancel=true;if(live)t.phase="cleanup";else if(m==="cancel-unpin")t.pin=false;break;
   case "retire": if(!s.cancel||!(running||parked))return null;t.phase="cleanup";t.pin=false;break;
   case "close": if(s.phase!=="cleanup"||s.drops.length!==s.init.length&&m!=="close-before-cleanup")return null;t.phase="dead";t.owner=0;break;
   default: throw Error(a);
  }
  return t;
 }
 function inv(s,prev,action){
  if(s.writer&&s.readers)return "exclusive writer";
  if(prev&&action==="move"&&(prev.writer||prev.readers))return "move during active loan";
  if(prev&&action==="resume"&&prev.cancel)return "cancelled resume";
  if(s.pin!==(s.phase==="running"||s.phase==="parked"))return "continuation pin";
  if(s.drops.some((v,i)=>v!==s.init[s.init.length-1-i]))return "reverse initialized-slot cleanup";
  if(s.drops.length&&s.phase!=="cleanup"&&s.phase!=="dead")return "cleanup before retirement";
  if(s.phase==="dead"&&(s.owner!==0||s.drops.length!==s.init.length))return "terminal cleanup";
  if(s.phase!=="dead"&&![1,2].includes(s.owner))return "unique owner";
  return null;
 }
 function explore(m=""){
  const q=[{s:start,path:[]}],seen=new Set([JSON.stringify(start)]);let accepted=0,rejected=0;
  for(let i=0;i<q.length;i++){
   const {s,path}=q[i];
   for(const a of actions){const t=step(s,a,m);if(!t){rejected++;continue;}accepted++;const fail=inv(t,s,a);if(fail)return {fail,trace:[...path,a],states:seen.size,accepted,rejected};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,path:[...path,a]});}}
  }
  return {states:seen.size,accepted,rejected,fail:null};
 }
 function replay(events){
  let s=start;
  for(let i=0;i<events.length;i++){const a=events[i];if(!actions.includes(a))return {ok:false,index:i,why:"unknown event"};const t=step(s,a);if(!t)return {ok:false,index:i,why:"illegal transition"};const fail=inv(t,s,a);if(fail)return {ok:false,index:i,why:fail};s=t;}
  return s.phase==="dead"?{ok:true}:{ok:false,index:events.length,why:"incomplete terminal trace"};
 }
 const baseline=explore();if(baseline.fail)throw Error(JSON.stringify(baseline));
 const detected=mutations.map(m=>({mutation:m,...explore(m)}));if(detected.some(x=>!x.fail))throw Error(JSON.stringify(detected));
 const p=["init2","init0","init1","publish"],d=["drop1","drop0","drop2","close"];
 const traces=[
  ["partial-init",["init2","init0","abort","drop0","drop2","close"],true],
  ["normal",[...p,"cancel",...d],true],
  ["cancel-parked",[...p,"invoke","yield","cancel","retire",...d],true],
  ["resume-before-cancel",[...p,"invoke","yield","resume","cancel","retire",...d],true],
  ["reader-writer",[...p,"read","unread","write","unwrite","move","cancel",...d],true],
  ["fifo",[...p,"cancel","drop2","drop0","drop1","close"],false],
  ["early-cleanup",[...p,"invoke","yield","cancel",...d],false],
  ["late-resume",[...p,"invoke","yield","cancel","resume","retire",...d],false],
  ["missing-drop",[...p,"cancel","drop1","drop0","close"],false],
  ["loan-conflict",[...p,"read","write","unwrite","unread","cancel",...d],false],
  ["incomplete",[...p,"cancel","drop1"],false],
  ["unknown-event",[...p,"fake-success"],false]
 ].map(([name,events,want])=>({name,want,...replay(events)}));
 if(traces.some(t=>t.ok!==t.want))throw Error(JSON.stringify(traces));
 return {baseline,detected,traces};
})();
console.log(JSON.stringify(report,null,2));
