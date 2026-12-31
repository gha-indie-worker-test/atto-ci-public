// Bounded single-effect composition of budget exposure, migration and revocation.
// Atomic trusted control-plane transitions; authenticated definitive outcome assumed.
// No sibling contention, provider execution proof, persistence, or liveness theorem.
function verify(){
 const modes=["move_without_capacity","restore_right_on_move","dispatch_without_right","refund_unknown","retry_uncertain","stale_reconcile","wrong_receipt"];
 let states=0,edges=0,terminals=0;
 const witness=Object.fromEntries(modes.map(m=>[m,0]));
 const coverage={move_held:0,move_spent:0,revoke_claimed:0,late_outcome:0,reconcile_after_revoke:0,stale_denial:0,refund:0,cancel:0,settle:0};
 for(let c0=0;c0<=2;c0++)for(let c1=0;c1<=2;c1++)for(let cost=1;cost<=2;cost++)for(const right0 of [0,1])for(const right1 of [0,1])for(const revokeParent of [0,1]){
  const caps=[c0,c1];
  const initial={parent:0,policy:[right0,right1],right:right0,epoch:0,moved:false,revoked:false,phase:0,held:0,spent:0,claims:0,outcome:0,receiptEpoch:-1,receiptOutcome:0,attempt:0};
  // Phase: 0 absent, 1 reserved, 2 uncertain, 3 settled, 4 cancelled,
  // 5 definitive no-effect. Receipt outcome: 0 unknown, 1 applied, 2 not applied.
  function successors(s,mode="reference"){
   const out=[],put=(k,p)=>out.push([k,{...s,...p}]);
   if(!s.moved&&(s.held+s.spent<=caps[1]||mode==="move_without_capacity"))
    put("move",{parent:1,moved:true,epoch:s.epoch+1,right:(mode==="restore_right_on_move"?right1:s.right& s.policy[1])});
   if(!s.revoked){
    const policy=s.policy.slice();policy[revokeParent]=0;
    put("revoke",{policy,revoked:true,right:s.parent===revokeParent?0:s.right,epoch:s.epoch+Number(s.parent===revokeParent)});
   }
   if(s.phase===0&&s.right&&cost<=caps[s.parent])put("reserve",{phase:1,held:cost});
   if(s.phase===1&&(s.right||mode==="dispatch_without_right"))put("claim",{phase:2,claims:1});
   if(s.phase===1)put("cancel",{phase:4,held:0});
   if(s.phase===2&&s.outcome===0){
    put("provider_applied",{outcome:1});put("provider_not_applied",{outcome:2});
    if(mode==="refund_unknown")put("refund",{phase:5,held:0});
    if(mode==="retry_uncertain")put("claim",{claims:s.claims+1});
   }
   if(s.phase===2&&s.outcome!==0&&s.attempt===0)put("prepare_receipt",{attempt:1,receiptEpoch:s.epoch,receiptOutcome:s.outcome});
   if(s.attempt===1){
    const fresh=s.receiptEpoch===s.epoch||mode==="stale_reconcile";
    if(s.phase===2&&fresh){
     const o=mode==="wrong_receipt"?3-s.receiptOutcome:s.receiptOutcome;
     put(o===1?"settle":"refund",{phase:o===1?3:5,held:0,spent:o===1?cost:0,attempt:2});
    }else put("stale_denial",{attempt:2});
   }
   // Allow one fresh retry of verification after a stale denial, not dispatch.
   if(s.attempt===2&&s.phase===2&&s.receiptEpoch!==s.epoch)put("retry_verification",{attempt:0,receiptEpoch:-1,receiptOutcome:0});
   return out;
  }
  function valid(s,k,t){
   if(t.right&~t.policy[t.parent]||t.right&~s.right||t.epoch<s.epoch)return false;
   if(t.held<0||t.spent<0||t.held+t.spent>caps[t.parent]||t.claims>1||t.spent<s.spent)return false;
   if((t.phase===1||t.phase===2)!==(t.held===cost))return false;
   if((t.phase===3)!==(t.spent===cost))return false;
   if(t.phase===3&&t.outcome!==1||t.phase===5&&t.outcome!==2)return false;
   if(s.phase>=3&&t.phase!==s.phase)return false;
   if(k==="claim"&&(!s.right||s.phase!==1))return false;
   if(k==="settle"||k==="refund"){
    if(s.phase!==2||s.receiptEpoch!==s.epoch||s.receiptOutcome!==s.outcome||s.attempt!==1)return false;
   }
   return true;
  }
  const queue=[initial],seen=new Set([JSON.stringify(initial)]);
  for(let i=0;i<queue.length;i++){
   const s=queue[i];states++;if(s.phase>=3)terminals++;
   for(const [k,t] of successors(s)){
    edges++;if(!valid(s,k,t))throw Error("invariant "+JSON.stringify({caps,cost,s,k,t}));
    if(k==="move"&&s.held)coverage.move_held++;
    if(k==="move"&&s.spent)coverage.move_spent++;
    if(k==="revoke"&&s.phase===2)coverage.revoke_claimed++;
    if(k.startsWith("provider_")&&s.moved)coverage.late_outcome++;
    if((k==="settle"||k==="refund")&&!s.right)coverage.reconcile_after_revoke++;
    if(k in coverage)coverage[k]++;
    const id=JSON.stringify(t);if(!seen.has(id)){seen.add(id);queue.push(t)}
   }
   for(const m of modes)for(const [k,t] of successors(s,m))if(!valid(s,k,t))witness[m]++;
  }
 }
 if(Object.values(witness).some(v=>!v)||Object.values(coverage).some(v=>!v))throw Error("missing coverage");
 return {states,edges,terminal_states:terminals,coverage,witness};
}
console.log(JSON.stringify(verify(),null,2));
