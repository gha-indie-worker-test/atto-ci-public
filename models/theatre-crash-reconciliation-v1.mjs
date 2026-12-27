// Bounded crash/reconciliation model: one request, two owners, three abstract voters. Atomic quorum fence and durable ledger assumed, not implemented.
// Run: node models/theatre-crash-reconciliation-v1.mjs
function verify(){
 const start={mask:7,epoch:1,owner:0,alive:[true,true],oldClean:false,admitted:false,token:0,pin:0,policy:1,retired:false,ledger:0,observed:0,uncertain:false,effects:0};
 const ops=["lose0","lose1","lose2","gain0","gain1","gain2","crash","failover","admit","apply","reply","reconcile","retry","oldApply","clean","replace","retire"];
 const quorum=s=>[0,1,2].filter(i=>s.mask&(1<<i)).length>=2;
 const mutants=["minority_failover","stale_apply","duplicate_retry","guess_no_effect","lost_commit","retire_before_cleanup","mixed_policy","reply_without_ledger"];
 function step(s,op,m){
  const t={...s,alive:[...s.alive]},i=Number(op.slice(-1));
  if(op.startsWith("lose"))t.mask&=~(1<<i);
  if(op.startsWith("gain"))t.mask|=1<<i;
  if(op==="crash"&&s.alive[0]){t.alive[0]=false;if(s.admitted&&!s.observed)t.uncertain=true;}
  if(op==="failover"&&s.epoch===1&&!s.alive[0]&&(quorum(s)||m==="minority_failover")){t.owner=1;t.epoch=2;if(m==="lost_commit")t.ledger=0;}
  if(op==="admit"&&!s.admitted&&s.alive[s.owner]&&quorum(s)){t.admitted=true;t.token=s.epoch;t.pin=s.policy;}
  if(op==="apply"&&s.admitted&&!s.uncertain&&!s.ledger&&s.token===s.epoch&&s.alive[s.owner]&&quorum(s)){t.ledger=1;t.effects++;if(m==="mixed_policy")t.pin=s.policy;}
  if(op==="oldApply"&&s.admitted&&s.epoch===2&&!s.ledger&&m==="stale_apply"){t.ledger=1;t.effects++;}
  if(op==="reply"&&s.admitted&&!s.observed&&!s.uncertain&&(s.ledger||m==="reply_without_ledger"))t.observed=1;
  if(op==="reconcile"&&s.uncertain&&s.epoch===2&&quorum(s)){t.observed=m==="guess_no_effect"?2:s.ledger?1:2;t.uncertain=false;}
  if(op==="retry"&&s.observed===1&&m==="duplicate_retry"){t.effects++;}
  if(op==="clean"&&!s.alive[0])t.oldClean=true;
  if(op==="replace"&&s.policy===1)t.policy=2;
  if(op==="retire"&&s.policy===2&&(!s.admitted||s.pin!==1||s.observed&&(!s.alive[0]?s.oldClean:s.token===2)||m==="retire_before_cleanup"))t.retired=true;
  return t;
 }
 function check(s,op,t){
  if(t.epoch!==s.epoch&&!quorum(s))return "minority acquired ownership";
  if(t.effects>s.effects&&(op!=="apply"||s.token!==s.epoch||!quorum(s)||!s.alive[s.owner]))return "effect outside current fenced authorization";
  if(t.effects>1)return "duplicate effect";
  if(t.ledger!==t.effects)return "durable effect receipt lost";
  if(t.observed===1&&!t.ledger||t.observed===2&&t.ledger)return "incorrect reconciliation outcome";
  if(s.observed&&s.observed!==t.observed)return "terminal result changed";
  if(s.admitted&&s.pin!==t.pin)return "policy pin changed";
  if(t.retired&&t.admitted&&t.pin===1&&(!t.observed||!t.alive[0]&&!t.oldClean))return "old policy retired before outcome and cleanup";
  return null;
 }
 function explore(m){
  const q=[{s:start,trace:[]}],seen=new Set([JSON.stringify(start)]);let transitions=0;const witnesses={crashBeforeEffect:false,crashAfterEffect:false,minorityBlocked:false,newOwner:false,cleanupAfterReconciliation:false};
  for(let j=0;j<q.length;j++){const {s,trace}=q[j];
   if(s.epoch===2&&s.observed===2)witnesses.crashBeforeEffect=true;
   if(s.epoch===2&&s.observed===1&&s.ledger)witnesses.crashAfterEffect=true;
   if(!s.alive[0]&&!quorum(s)&&s.epoch===1)witnesses.minorityBlocked=true;
   if(s.token===2&&s.effects===1)witnesses.newOwner=true;
   if(s.oldClean&&s.observed&&s.retired&&s.pin===1&&!s.alive[0])witnesses.cleanupAfterReconciliation=true;
   for(const op of ops){const t=step(s,op,m),err=check(s,op,t);transitions++;if(err)return {err,trace:[...trace,op]};const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,op]});}}
  }return {states:seen.size,transitions,witnesses};
 }
 const baseline=explore("none");if(baseline.err||!Object.values(baseline.witnesses).every(Boolean))throw Error(JSON.stringify(baseline));
 const detected={};for(const m of mutants){const r=explore(m);if(!r.err)throw Error("undetected "+m);detected[m]=r;}return {baseline,detected};
}
console.log(JSON.stringify(verify(),null,2));
