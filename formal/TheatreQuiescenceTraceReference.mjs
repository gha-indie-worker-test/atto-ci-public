// HOST_ONLY: quiescence acknowledgements are separate from cancellation and restart.
// Deterministic trace vectors and differential abstract oracles for future backend adapters.
console.log(JSON.stringify((function verify(){
 const CAP=2,MAX=3,MAX_EPOCH=1;
 const fresh=()=>({epoch:0,next:1,slots:[null,null],completed:[]});
 const copy=x=>JSON.parse(JSON.stringify(x)),key=JSON.stringify;
 const actions=[["restart"]];
 for(let slot=0;slot<CAP;slot++){
  actions.push(["admit",slot]);
  for(let id=0;id<=MAX+1;id++)for(const op of ["settle","cancel","quiesce","retire"])actions.push([op,slot,id]);
 }
 // Abstract contract; quiesce is a trusted physical acknowledgement, not inferred from restart.
 function reference(s,a,mutant=""){
  const [op,i,id]=a,t=copy(s),p=s.slots[i];
  const deny=reason=>[reason,s],ok=()=>["ok",t];
  if(op==="restart"){if(s.epoch===MAX_EPOCH)return deny("epoch_exhausted");t.epoch++;return ok();}
  if(op==="admit"){if(p)return deny("occupied");if(s.next>MAX)return deny("identity_exhausted");t.slots[i]={id:s.next,epoch:s.epoch,phase:"live",quiet:false};t.next++;return ok();}
  if(!p)return deny("empty");
  if(p.id!==id&&mutant!=="wrong_id")return deny("stale_identity");
  if(op==="settle"){if(p.phase!=="live")return deny("terminal");if(p.epoch!==s.epoch&&mutant!=="stale_epoch")return deny("stale_epoch");t.slots[i].phase="settled";t.completed.push(p.id);return ok();}
  if(op==="cancel"){if(p.phase!=="live")return deny("terminal");t.slots[i].phase="cancelled";return ok();}
  if(op==="quiesce"){if(p.quiet)return deny("already_quiet");if(p.phase==="live"&&p.epoch===s.epoch)return deny("still_live");t.slots[i].quiet=true;return ok();}
  if(op==="retire"){if(!p.quiet&&mutant!=="retire_without_ack")return deny("not_quiet");t.slots[i]=null;return ok();}
  throw Error("unknown operation");
 }
 // Independently structured oracle: classify by operation and ordered guard table.
 function table(s,a){
  const [op,i,id]=a,p=s.slots[i],t=copy(s);
  const valid={restart:[s.epoch<MAX_EPOCH,"epoch_exhausted"],admit:[!p,"occupied"]};
  if(op in valid){if(!valid[op][0])return [valid[op][1],s];if(op==="restart"){t.epoch+=1;return ["ok",t];}if(s.next>MAX)return ["identity_exhausted",s];t.slots[i]={id:t.next++,epoch:t.epoch,phase:"live",quiet:false};return ["ok",t];}
  if(p==null)return ["empty",s];if(id!==p.id)return ["stale_identity",s];
  const current=p.epoch===s.epoch,live=p.phase==="live";
  const guards={settle:[[live,"terminal"],[current,"stale_epoch"]],cancel:[[live,"terminal"]],quiesce:[[!p.quiet,"already_quiet"],[!live||!current,"still_live"]],retire:[[p.quiet,"not_quiet"]]};
  for(const [pass,reason] of guards[op])if(!pass)return [reason,s];
  switch(op){case "settle":t.completed=[...s.completed,id];t.slots[i].phase="settled";break;case "cancel":t.slots[i].phase="cancelled";break;case "quiesce":t.slots[i].quiet=true;break;case "retire":t.slots[i]=null;break;}
  return ["ok",t];
 }
 const states=[fresh()],seen=new Set([key(states[0])]),outcomes={},witnesses={};let comparisons=0,accepted=0,denied=0;
 for(let i=0;i<states.length;i++){const s=states[i];for(const a of actions){
  const actual=reference(s,a),expected=table(s,a);comparisons++;
  if(key(actual)!==key(expected))throw Error("oracle divergence "+key({s,a,actual,expected}));
  const [result,t]=actual;outcomes[result]=(outcomes[result]||0)+1;
  if(result!=="ok"){denied++;if(key(t)!==key(s))throw Error("denial mutation");}else{accepted++;if(t.slots.filter(Boolean).length>CAP||new Set(t.completed).size!==t.completed.length)throw Error("invariant");if(a[0]==="retire"&&!s.slots[a[1]].quiet)throw Error("missing acknowledgement");if(!seen.has(key(t))){seen.add(key(t));states.push(t);}}
  for(const m of ["wrong_id","stale_epoch","retire_without_ack"])if(!witnesses[m]&&key(reference(s,a,m))!==key(expected))witnesses[m]={state:s,action:a,expected:expected[0],mutant:reference(s,a,m)[0]};
 }}
 if(Object.keys(witnesses).length!==3||!outcomes.not_quiet||!outcomes.identity_exhausted||!outcomes.stale_identity)throw Error("vacuous coverage");
 const scripts=[
 ["restart-is-not-retirement",[["admit",0],["restart"],["retire",0,1],["quiesce",0,1],["retire",0,1]]],
 ["cancel-is-not-retirement",[["admit",0],["cancel",0,1],["retire",0,1],["quiesce",0,1],["retire",0,1]]],
 ["reuse-fences-receipts",[["admit",0],["settle",0,1],["quiesce",0,1],["retire",0,1],["admit",0],["settle",0,1],["settle",0,2]]],
 ["identity-exhaustion",[["admit",0],["cancel",0,1],["quiesce",0,1],["retire",0,1],["admit",0],["admit",1],["cancel",0,2],["quiesce",0,2],["retire",0,2],["admit",0]]]
 ];
 const vectors=scripts.map(([name,trace])=>{let s=fresh();return {name,steps:trace.map(action=>{const [outcome,t]=reference(s,action);s=t;return {action,outcome,state:t};})};});
 return {bounds:{capacity:CAP,maxIdentity:MAX,maxEpoch:MAX_EPOCH},states:states.length,comparisons,accepted,denied,outcomes,witnesses,vectors,scope:"HOST_ONLY: independent abstract oracles; trusted quiescence input; no runtime refinement, liveness, or guest parity"};
})(),null,2));
