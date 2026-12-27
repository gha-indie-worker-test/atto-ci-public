// Finite overlapping supervisor failure model; two siblings, one shared restart credit, abstract parent escalation and cleanup.
// Run: node models/supervisor-overlapping-failures-v1.mjs
function verify(){
 // Two siblings; independent simultaneous failures; one shared restart credit; abstract root escalation.
 const start={life:[0,0],work:[0,0],epoch:[1,1],pending:[0,0],plan:0,credit:1,spent:0,root:0,full:false,deny:false};
 const actions=["start","panic","clean","finish","deliver","replay","stale"].flatMap(x=>[x+"0",x+"1"]).concat(["commit","rootDeliver","full","empty","deny","allow"]);
 const strategies=["one_for_one","one_for_all","rest_for_one"];
 const mutants=["drop_second_notice","duplicate_debit","early_commit","drop_pending_on_commit","wrong_scope","blocked_control","stale_replay","duplicate_escalation"];
 const mask=(st,i)=>st==="one_for_all"||st==="rest_for_one"&&i===0?3:1<<i;
 function step(s,op,st,mut){
  const t=JSON.parse(JSON.stringify(s)),i=Number(op.slice(-1)),k=op.slice(0,-1);
  if(k==="start"&&s.life[i]===0&&!s.work[i]&&!s.deny)t.work[i]=1;
  if(k==="finish"&&s.life[i]===0&&s.work[i]===1)t.work[i]=0;
  if(k==="panic"&&s.life[i]===0){t.life[i]=1;if(s.work[i])t.work[i]=2;if(mut!=="drop_second_notice"||!s.pending.some(Boolean))t.pending[i]=s.epoch[i];}
  if(k==="clean"&&s.work[i]===2)t.work[i]=0;
  if(k==="deliver"&&s.pending[i]===s.epoch[i]){
   if(mut==="blocked_control"&&(s.full||s.deny))return t;
   t.pending[i]=0;
   if(s.plan&(1<<i)){if(mut==="duplicate_debit")t.spent++;}
   else if(s.credit){t.credit=0;t.spent++;t.plan=mut==="wrong_scope"? (mask(st,i)===3?1<<i:3):mask(st,i);}
   else {t.plan=3;if(!s.root)t.root=1;}
   for(let j=0;j<2;j++)if(t.plan&(1<<j)){t.life[j]=1;if(t.work[j])t.work[j]=2;}
  }
  if(op==="commit"&&s.plan&&(!s.work.some((w,j)=>w&&(s.plan&(1<<j)))||mut==="early_commit")&&(!s.pending.some((p,j)=>p&&(s.plan&(1<<j)))||mut==="drop_pending_on_commit")){
   for(let j=0;j<2;j++)if(s.plan&(1<<j)){t.life[j]=s.root?2:0;if(!s.root)t.epoch[j]++;if(mut==="drop_pending_on_commit")t.pending[j]=0;}
   t.plan=0;
  }
  if(op==="rootDeliver"&&s.root===1)t.root=2;
  if(op==="rootDeliver"&&s.root===2&&mut==="duplicate_escalation")t.root=3;
  if(k==="replay"&&s.epoch[i]===2&&mut==="stale_replay")t.pending[i]=1;
  if(op==="full")t.full=true;if(op==="empty")t.full=false;if(op==="deny")t.deny=true;if(op==="allow")t.deny=false;
  return t;
 }
 function check(s,op,t,st){
  const i=Number(op.slice(-1)),k=op.slice(0,-1);
  if(t.spent>1||t.credit+t.spent!==1)return "restart budget debited twice";
  if(t.root>2||s.root>t.root)return "duplicate or regressing escalation";
  if(k==="panic"&&s.life[i]===0&&(t.pending[i]!==s.epoch[i]||t.life[i]!==1))return "lost independent failure";
  if(k==="deliver"&&s.pending[i]===s.epoch[i]){
   if(t.pending[i])return "CONTROL blocked";
   if(!(s.plan&(1<<i))&&s.credit&&t.plan!==mask(st,i))return "wrong restart scope";
   if(!(s.plan&(1<<i))&&!s.credit&&(!t.root||t.plan!==3))return "missing escalation";
  }
  if(k==="stale"||k==="replay")if(JSON.stringify(s)!==JSON.stringify(t))return "stale or duplicate receipt accepted";
  for(let j=0;j<2;j++){
   if(t.pending[j]&&t.pending[j]!==t.epoch[j])return "notice epoch mismatch";
   if(s.pending[j]&&!t.pending[j]&&op!=="deliver"+j)return "unconsumed terminal notice lost";
   if(t.plan&(1<<j)&&t.life[j]!==1)return "target not fenced";
   if(t.epoch[j]!==s.epoch[j]&&(s.work[j]||s.pending[j]||!(s.plan&(1<<j))))return "restart before drain";
   if(t.life[j]===2&&(t.work[j]||t.pending[j]))return "stopped before cleanup";
   if(t.epoch[j]>2)return "incarnation budget exceeded";
  }
  return null;
 }
 function explore(st,mut){
  const q=[{s:start,trace:[]}],seen=new Set([JSON.stringify(start)]);let transitions=0;const witnesses={overlapping:false,restart:false,escalation:false,coalesced:false};
  for(let j=0;j<q.length;j++){const {s,trace}=q[j];
   if(s.pending.every(Boolean))witnesses.overlapping=true;
   if(s.epoch.includes(2))witnesses.restart=true;
   if(s.root===2&&s.life.every(x=>x===2))witnesses.escalation=true;
   if(s.epoch.every(x=>x===2)&&s.spent===1&&!s.root)witnesses.coalesced=true;
   for(const op of actions){const t=step(s,op,st,mut),err=check(s,op,t,st);transitions++;if(err)return {err,trace:[...trace,op]};const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,trace:[...trace,op]});}}
  }
  return {states:seen.size,transitions,witnesses};
 }
 const baseline={};for(const st of strategies){const r=explore(st,"none");if(r.err||!r.witnesses.overlapping||!r.witnesses.restart||!r.witnesses.escalation||(st!=="one_for_one"&&!r.witnesses.coalesced))throw Error(JSON.stringify(r));baseline[st]=r;}
 const detected={};for(const m of mutants){const r=explore("one_for_all",m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}return {baseline,detected};
}
console.log(JSON.stringify(verify(), null, 2));
