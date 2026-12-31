// Bounded repeated recovery, two contender identities, three epochs, one uncertain effect.
// Trusted atomic transitions and authentic immutable outcome assumed; delayed receipt tokens retained after crash.
// Not a distributed, provider, machine-width, runtime, or liveness proof.
function verify(){
 const modes=["stale_activation","stale_settlement","duplicate_settlement","unknown_refund","lose_hold_on_crash"];
 const bad=Object.fromEntries(modes.map(x=>[x,0]));
 let states=0,edges=0,terminal=0;
 const cov={second_recovery:0,crash_pending:0,crash_terminal:0,stale_activation_denied:0,stale_settlement_denied:0,settle_applied:0,settle_no_effect:0};
 for(const cost of [1,2]){
  const initial={epoch:1,owner:-1,seen:[0,0],receipt:[0,0],outcome:0,phase:0,held:cost,spent:0,settlements:0};
  // 0 pending uncertain effect, 1 committed, 2 definitive no-effect.
  function put(s,k,i,p){return [k,i,{...s,...p}]}
  function next(s,mode="reference"){
   const a=[];
   for(let i=0;i<2;i++){
    if(s.seen[i]!==s.epoch){const seen=s.seen.slice();seen[i]=s.epoch;a.push(put(s,"observe",i,{seen}));}
    if(s.epoch<3&&s.seen[i]>0){
     if(s.seen[i]===s.epoch||mode==="stale_activation")a.push(put(s,"activate",i,{epoch:s.epoch+1,owner:i}));
     else a.push(put(s,"deny_activation",i,{}));
    }
    if(s.owner===i)a.push(put(s,"crash",i,{owner:-1,held:mode==="lose_hold_on_crash"?0:s.held}));
    if(s.owner===i&&s.outcome&&s.receipt[i]!==s.epoch){
     const receipt=s.receipt.slice();receipt[i]=s.epoch;a.push(put(s,"verify",i,{receipt}));
    }
    if(s.receipt[i]){
     const fresh=s.owner===i&&s.receipt[i]===s.epoch;
     if((fresh||mode==="stale_settlement")&&(s.phase===0||mode==="duplicate_settlement")&&s.outcome)
      a.push(put(s,"settle",i,{phase:s.outcome,held:0,spent:s.spent+(s.outcome===1?cost:0),settlements:s.settlements+1}));
     else a.push(put(s,"deny_settlement",i,{}));
    }
    if(mode==="unknown_refund"&&s.owner===i&&s.phase===0&&!s.outcome)
     a.push(put(s,"settle",i,{phase:2,held:0,settlements:1}));
   }
   if(!s.outcome)for(const outcome of [1,2])a.push(put(s,"outcome",-1,{outcome}));
   return a;
  }
  function valid(s,k,i,t){
   if(t.epoch<s.epoch||t.epoch>3||t.held<0||t.spent<0||t.held+t.spent>cost||t.settlements>1)return false;
   if(t.phase===0&&(t.held!==cost||t.spent!==0||t.settlements!==0))return false;
   if(t.phase!==0&&(t.phase!==t.outcome||t.held!==0||t.spent!==(t.phase===1?cost:0)||t.settlements!==1))return false;
   if(s.outcome&&t.outcome!==s.outcome||s.phase&&t.phase!==s.phase)return false;
   if(k==="activate"&&(s.seen[i]!==s.epoch||t.epoch!==s.epoch+1||t.owner!==i))return false;
   if(k==="settle"&&(s.owner!==i||s.receipt[i]!==s.epoch||!s.outcome||s.phase!==0))return false;
   if(k==="crash"&&(t.held!==s.held||t.spent!==s.spent||t.phase!==s.phase||t.epoch!==s.epoch))return false;
   return true;
  }
  const q=[initial],seen=new Set([JSON.stringify(initial)]);
  for(let j=0;j<q.length;j++){
   const s=q[j];states++;if(s.phase)terminal++;
   for(const [k,i,t] of next(s)){
    edges++;if(!valid(s,k,i,t))throw Error("reference violation "+JSON.stringify({s,k,i,t}));
    if(k==="activate"&&t.epoch===3&&s.phase===0&&s.owner===-1)cov.second_recovery++;
    if(k==="crash")cov[s.phase?"crash_terminal":"crash_pending"]++;
    if(k==="deny_activation")cov.stale_activation_denied++;
    if(k==="deny_settlement")cov.stale_settlement_denied++;
    if(k==="settle")cov[t.phase===1?"settle_applied":"settle_no_effect"]++;
    const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t)}
   }
   for(const m of modes)for(const [k,i,t] of next(s,m))if(!valid(s,k,i,t))bad[m]++;
  }
 }
 if(Object.values(cov).some(x=>!x)||Object.values(bad).some(x=>!x))throw Error("coverage gap");
 return {states,edges,terminal,cov,bad};
}
console.log(JSON.stringify(verify(),null,2));
