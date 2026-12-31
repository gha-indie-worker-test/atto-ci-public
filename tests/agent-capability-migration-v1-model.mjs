// Bounded two-parent capability migration model; one move, revoke, and pending action.
// Trusted atomic control-plane transitions; no external side effects or distributed liveness.
function verify(){
 const mutations=["cached_target_policy","restore_delegated_rights","skip_epoch_fence"];
 const counts={states:0,transitions:0,completed:0,moved:0,revoked:0,committed:0,denied:0};
 const witnesses=Object.fromEntries(mutations.map(x=>[x,0]));
 for(let p0=0;p0<4;p0++)for(let p1=0;p1<4;p1++)for(let rights=0;rights<4;rights++){
  if((rights&~p0)!==0)continue;
  for(let revokeParent=0;revokeParent<2;revokeParent++)for(const revokeBit of [1,2])for(const actionBit of [1,2]){
   const initial={pol:[p0,p1],parent:0,rights,epoch:0,move:0,targetSnapshot:-1,revoke:0,action:0,actionEpoch:-1,actionParent:-1,authorized:false,result:-1};
   function next(s,mode="reference"){
    const out=[];
    if(s.move===0)out.push(["prepare_move",{...s,move:1,targetSnapshot:s.pol[1]}]);
    if(s.move===1){
     const target=mode==="cached_target_policy"?s.targetSnapshot:s.pol[1];
     const authority=mode==="restore_delegated_rights"?rights:s.rights;
     out.push(["move",{...s,parent:1,rights:authority&target,epoch:s.epoch+1,move:2}]);
    }
    if(!s.revoke){
     const pol=s.pol.slice();pol[revokeParent]&=~revokeBit;
     const current=s.parent===revokeParent;
     out.push(["revoke",{...s,pol,rights:current?s.rights&pol[revokeParent]:s.rights,epoch:s.epoch+Number(current),revoke:1}]);
    }
    if(s.action===0)out.push(["prepare_action",{...s,action:1,actionEpoch:s.epoch,actionParent:s.parent,authorized:!!(s.rights&actionBit)}]);
    if(s.action===1){
     const ok=s.authorized&&(mode==="skip_epoch_fence"||(s.actionEpoch===s.epoch&&s.actionParent===s.parent))&&!!(s.rights&actionBit);
     out.push(["finish_action",{...s,action:2,result:Number(ok)}]);
    }
    return out;
   }
   function valid(s,kind,t){
    if((t.rights&~t.pol[t.parent])!==0||(t.rights&~s.rights)!==0)return false;
    if(t.epoch<s.epoch)return false;
    if(kind==="finish_action"){
     const expected=s.authorized&&s.actionEpoch===s.epoch&&s.actionParent===s.parent&&!!(s.rights&actionBit);
     if(t.result!==Number(expected))return false;
    }
    return true;
   }
   const queue=[initial],seen=new Set([JSON.stringify(initial)]);
   for(let i=0;i<queue.length;i++){
    const s=queue[i];counts.states++;
    if(s.move===2&&s.revoke&&s.action===2)counts.completed++;
    for(const [kind,t] of next(s)){
     counts.transitions++;
     if(!valid(s,kind,t))throw Error("unsafe reference "+JSON.stringify({s,kind,t}));
     if(kind==="move")counts.moved++;if(kind==="revoke")counts.revoked++;
     if(kind==="finish_action")counts[t.result?"committed":"denied"]++;
     const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push(t)}
    }
    for(const m of mutations)for(const [kind,t] of next(s,m))if(!valid(s,kind,t))witnesses[m]++;
   }
  }
 }
 if(Object.values(witnesses).some(n=>n===0))throw Error("missing mutation witness");
 return {...counts,witnesses};
}
console.log(JSON.stringify(verify(),null,2));
