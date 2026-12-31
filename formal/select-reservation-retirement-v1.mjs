// Bounded independent host model: two distinct descriptors, two activations,
// one record per descriptor, owner-lane operations. Not compiler/scheduler proof.
// Run: node formal/select-reservation-retirement-v1.mjs
function explore(mutant="none") {
  const seed={g:0,phase:"idle",debt:[false,false],pending:[false,false],record:["source","source"],winners:[-1,-1],reclaimed:false};
  const actions=[["begin"],["stop"],["reclaim"]];
  for(let i=0;i<2;i++){actions.push(["start",i],["complete",i]);for(let g=1;g<=2;g++)actions.push(["retire",i,g],["commit",i,g]);}
  for(let g=1;g<=2;g++)actions.push(["cancel",g]);
  function step(s,a){
    const n=JSON.parse(JSON.stringify(s)),[op,i,g]=a;
    if(s.reclaimed)return n;
    if(op==="begin"&&s.g<2&&["idle","won","cancelled"].includes(s.phase)&&!s.debt.some(Boolean)){
      n.g++;n.phase="live";n.pending=[true,true];n.debt=[true,true];
    }else if(op==="start"&&s.phase==="live"&&s.pending[i]&&s.record[i]==="source"){
      n.record[i]="flight";
    }else if(op==="complete"&&s.record[i]==="flight"){
      n.record[i]=s.phase==="stopped"?"discarded":"staged";
    }else if(op==="retire"&&s.g===g&&s.debt[i]){
      n.debt[i]=false;
    }else if(op==="commit"&&(s.phase==="live"||(mutant==="double_commit"&&s.phase==="won"))&&(s.g===g||mutant==="stale_commit")&&(s.pending[i]||mutant==="double_commit")&&(!s.debt[i]||mutant==="early_commit")&&s.record[i]==="staged"){
      n.record[i]="consumed";n.winners[s.g-1]=i;n.phase="won";n.pending=[false,false];
      if(mutant==="consume_loser"&&n.record[1-i]==="staged")n.record[1-i]="consumed";
    }else if(op==="cancel"&&s.phase==="live"&&s.g===i){
      n.phase="cancelled";n.pending=[false,false];
      if(mutant==="cancel_consumes")n.record=n.record.map(x=>x==="staged"?"consumed":x);
    }else if(op==="stop"){
      n.phase="stopped";n.pending=[false,false];n.record=n.record.map(x=>["source","staged"].includes(x)?"discarded":x);
    }else if(op==="reclaim"&&s.phase==="stopped"&&(mutant==="early_reclaim"||(!s.debt.some(Boolean)&&!s.record.includes("flight")))){
      n.reclaimed=true;
    }
    return n;
  }
  function check(s,a,n){
    const [op,i,g]=a, changed=JSON.stringify(s)!==JSON.stringify(n);
    if(n.reclaimed&&(n.phase!=="stopped"||n.debt.some(Boolean)||n.record.includes("flight")))return "physical retirement";
    if(n.phase!=="live"&&n.pending.some(Boolean))return "terminal pending";
    const consumed=n.record.filter(x=>x==="consumed").length;
    if(consumed!==n.winners.filter(x=>x!==-1).length)return "ownership conservation";
    for(let j=0;j<2;j++){
      if(s.record[j]==="consumed"&&n.record[j]!=="consumed")return "consumption reversal";
      if(n.record[j]==="consumed"&&s.record[j]!=="consumed"&&!(op==="commit"&&j===i&&g===s.g&&s.phase==="live"&&s.pending[j]&&!s.debt[j]&&s.record[j]==="staged"))return "unauthorized consumption";
      if(s.winners[j]!==-1&&n.winners[j]!==s.winners[j])return "winner overwritten";
    }
    if(op==="begin"&&changed&&s.debt.some(Boolean))return "carrier reuse";
    if(op==="retire"&&changed&&g!==s.g)return "stale retirement";
    if(op==="cancel"&&changed&&i!==s.g)return "stale cancellation";
    return null;
  }
  const queue=[seed],seen=new Set([JSON.stringify(seed)]);let transitions=0;
  for(let k=0;k<queue.length;k++){
    for(const a of actions){const n=step(queue[k],a);transitions++;const error=check(queue[k],a,n);if(error)return {error,states:seen.size,transitions,action:a,before:queue[k],after:n};const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);queue.push(n);}}
  }
  return {states:seen.size,transitions,error:null};
}
const good=explore();
if(good.error) throw new Error(JSON.stringify(good));
console.log(JSON.stringify(good));
for(const m of ["double_commit","stale_commit","early_commit","consume_loser","cancel_consumes","early_reclaim"]) {
  const r=explore(m);
  if(!r.error) throw new Error("undetected mutation: "+m);
  console.log(m+": "+r.error);
}
