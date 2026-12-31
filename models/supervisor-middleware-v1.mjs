// Finite supervisor middleware reference model; two ordered children, one incident at a time, one restart credit, abstract physical cleanup.
// Run: node models/supervisor-middleware-v1.mjs
function model(){
 // Two ordered children, one fault at a time, one restart credit, two incarnations.
 // life: 0 active, 1 fenced, 2 stopped; turn: 0 idle, 1 running, 2 suspended, 3 cleanup.
 const start={life:[0,0],turn:[0,0],epoch:[1,1],pin:[0,0],mw:1,retired:false,full:false,deny:false,notice:0,noticeEpoch:0,plan:0,credit:1,escalated:false,rootPending:false,rootSeen:false};
 const ops=["dispatch","suspend","resume","complete","panic","cleanup","stale"].flatMap(x=>[x+"0",x+"1"]).concat(["full","empty","deny","allow","replace","retire","deliver","commit","rootDeliver","fake"]);
 const strategies=["one_for_one","one_for_all","rest_for_one"];
 const mutants=["swallow_panic","data_blocks_control","middleware_blocks_control","wrong_scope","early_restart","stale_completion","mixed_resume","early_retire","budget_bypass","fake_notice","drop_escalation"];
 const scope=(strategy,i)=>strategy==="one_for_all"?3:strategy==="rest_for_one"&&i===0?3:1<<i;
 function step(s,op,strategy,mut){
  const t=JSON.parse(JSON.stringify(s)),i=Number(op.slice(-1)),k=op.slice(0,-1);
  if(k==="dispatch"&&s.life[i]===0&&!s.escalated&&!s.deny&&s.turn[i]===0){t.turn[i]=1;t.pin[i]=s.mw;}
  if(k==="suspend"&&s.turn[i]===1)t.turn[i]=2;
  if(k==="resume"&&s.turn[i]===2&&s.life[i]===0){t.turn[i]=1;if(mut==="mixed_resume")t.pin[i]=s.mw;}
  if(k==="complete"&&s.turn[i]===1&&s.life[i]===0){t.turn[i]=0;t.pin[i]=0;}
  if(k==="panic"&&s.life[i]===0&&!s.plan&&!s.notice&&!s.escalated){
   if(mut==="swallow_panic"&&s.deny)return t;
   t.life[i]=1;if(s.turn[i])t.turn[i]=3;t.notice=i+1;t.noticeEpoch=s.epoch[i];
  }
  if(k==="cleanup"&&s.turn[i]===3){t.turn[i]=0;t.pin[i]=0;}
  if(k==="stale"&&s.epoch[i]===2&&s.turn[i]&&mut==="stale_completion"){t.turn[i]=0;t.pin[i]=0;}
  if(op==="full")t.full=true;if(op==="empty")t.full=false;
  if(op==="deny")t.deny=true;if(op==="allow")t.deny=false;
  if(op==="replace"&&s.mw===1)t.mw=2;
  if(op==="retire"&&s.mw===2&&(!s.pin.includes(1)||mut==="early_retire"))t.retired=true;
  if(op==="fake"&&!s.notice&&!s.plan&&!s.escalated&&mut==="fake_notice"){t.notice=1;t.noticeEpoch=2;}
  if(op==="deliver"&&s.notice&&!s.plan){
   if((mut==="data_blocks_control"&&s.full)||(mut==="middleware_blocks_control"&&s.deny))return t;
   const j=s.notice-1;
   if(s.noticeEpoch!==s.epoch[j])return t;
   if(s.credit===0){if(mut==="budget_bypass")t.plan=scope(strategy,j);else{t.plan=3;t.escalated=true;t.rootPending=mut!=="drop_escalation";}}
   else{t.credit=0;t.plan=mut==="wrong_scope"? (scope(strategy,j)===3?1<<j:3):scope(strategy,j);}
   t.notice=0;t.noticeEpoch=0;
   for(let z=0;z<2;z++)if(t.plan&(1<<z)){t.life[z]=1;if(s.turn[z])t.turn[z]=3;}
  }
  if(op==="commit"&&s.plan&&(!s.turn.some((v,j)=>v&&(s.plan&(1<<j)))||mut==="early_restart")){
   for(let j=0;j<2;j++)if(s.plan&(1<<j)){t.life[j]=s.escalated?2:0;if(!s.escalated)t.epoch[j]++;}
   t.plan=0;
  }
  if(op==="rootDeliver"&&s.rootPending){t.rootPending=false;t.rootSeen=true;}
  return t;
 }
 function check(s,op,t,strategy){
  if(s.retired&&!t.retired)return "retirement regressed";
  if(t.retired&&t.pin.includes(1))return "retired middleware still pinned";
  if(t.epoch.some(e=>e>2))return "restart budget exceeded";
  if(op==="fake"||op.startsWith("stale"))if(JSON.stringify(s)!==JSON.stringify(t))return "untrusted or stale event modified runtime";
  const i=Number(op.slice(-1));
  if(op.startsWith("panic")&&s.life[i]===0&&!s.plan&&!s.notice&&!s.escalated&&(t.notice!==i+1||t.noticeEpoch!==s.epoch[i]||t.life[i]!==1))return "panic not fenced and reported";
  if(op==="deliver"&&s.notice&&!s.plan){
   if(t.notice!==0)return "CONTROL blocked by DATA or middleware";
   if(s.credit===0){if(!t.escalated||!t.rootPending||t.plan!==3)return "restart exhaustion not escalated";}
   else if(t.plan!==scope(strategy,s.notice-1))return "wrong restart scope";
  }
  for(let j=0;j<2;j++){
   if(t.turn[j]===0&&t.pin[j]!==0||t.turn[j]!==0&&t.pin[j]===0)return "pin accounting";
   if(s.turn[j]&&t.turn[j]&&s.pin[j]!==t.pin[j])return "mixed middleware generation";
   if(t.epoch[j]!==s.epoch[j]&&(s.turn[j]||!(s.plan&(1<<j))))return "restart before physical cleanup";
   if(t.life[j]===2&&t.turn[j])return "stop before cleanup";
   if(t.plan&(1<<j))if(t.life[j]!==1)return "restart target not fenced";
  }
  if(op==="rootDeliver"&&s.rootPending&&!t.rootSeen)return "escalation not delivered";
  return null;
 }
 function explore(strategy,mut){
  const q=[{s:start,trace:[]}],seen=new Set([JSON.stringify(start)]);let transitions=0;const witnesses={restart:false,escalation:false,controlUnderPressure:false,pinnedUpgrade:false};
  for(let k=0;k<q.length;k++){const {s,trace}=q[k];
   if(s.epoch.some(e=>e===2))witnesses.restart=true;
   if(s.rootSeen&&s.life.every(x=>x===2))witnesses.escalation=true;
   if(s.full&&s.deny&&s.notice)witnesses.controlUnderPressure=true;
   if(s.mw===2&&s.pin.includes(1)&&s.turn.includes(2))witnesses.pinnedUpgrade=true;
   for(const op of ops){const t=step(s,op,strategy,mut),err=check(s,op,t,strategy);transitions++;if(err)return {err,trace:[...trace,op]};const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,trace:[...trace,op]});}}
  }
  return {states:seen.size,transitions,witnesses};
 }
 const baseline={};for(const strategy of strategies){const r=explore(strategy,"none");if(r.err||!Object.values(r.witnesses).every(Boolean))throw Error(JSON.stringify(r));baseline[strategy]=r;}
 const detected={};for(const m of mutants){const r=explore("one_for_one",m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}
 return {baseline,detected};
}
console.log(JSON.stringify(model(), null, 2));
