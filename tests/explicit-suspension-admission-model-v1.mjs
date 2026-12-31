// Three-child, two-epoch finite admission model. No compiler or runtime proof.
// Atomic commit, abort at any prepared prefix, concurrent terminal events, stale notification.
function verifyAdmission(){
 const initial={phase:0,stage:0,held:0,owned:7,consumed:0,terminal:0,epoch:0,pending:0,observed:0};
 // phase 0 idle, 1 preparing, 2 admitted, 3 rolled back, 4 retired;
 // 3 receipts, two registration epochs max. staged registration is private;
 // commit moves all receipts; rollback restores all original owners.
 const all=7,bit=i=>1<<i,clone=s=>({...s}),key=s=>JSON.stringify(s);
 function explore(mutant){
  const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);let transitions=0,sinks=0;
  function invariant(s){
   if((s.owned&s.consumed)!==0||(s.owned|s.consumed)!==all)return "receipt ownership partition";
   if(s.phase!==2&&s.phase!==4&&s.consumed!==0)return "partial receipt consumption before commit";
   if((s.phase===0||s.phase===3||s.phase===4)&&s.held!==0)return "leaked capacity";
   if(s.phase===2&&(s.consumed!==all||s.held!==all))return "non-atomic admission";
   if(s.observed&~s.terminal)return "nonterminal result observed";
   if(s.observed&~s.consumed)return "unowned result observed";
   if(s.phase===4&&s.observed!==all)return "retired before observing results";
   if(s.pending&~s.terminal)return "uncommitted wake";
   if(s.phase!==2&&s.pending!==0)return "wake escaped admission or retirement";
   if(s.pending&s.observed)return "duplicate wake after observation";
   return null;
  }
  for(let k=0;k<queue.length;k++){
   const {s,trace}=queue[k];const bad=invariant(s);if(bad)return{mutant,states:seen.size,transitions,violation:bad,trace};
   const next=[],add=(name,fn)=>{let t=clone(s);fn(t);next.push([name,t]);};
   if((s.phase===0||s.phase===3)&&s.epoch<2)add("begin epoch "+(s.epoch+1),t=>{t.phase=1;t.epoch++;t.stage=0;});
   if(s.phase===1){
    if(s.stage<3)add("reserve "+s.stage,t=>{t.held|=bit(t.stage);if(mutant==="consume-during-prepare"){t.owned&=~bit(t.stage);t.consumed|=bit(t.stage);}t.stage++;});
    add("rollback",t=>{t.phase=3;t.stage=0;if(mutant!=="leak-on-rollback")t.held=0;});
    if(s.stage===3)add("commit",t=>{t.phase=2;t.consumed=all;t.owned=0;t.pending=t.terminal;});
   }
   for(let i=0;i<3;i++){
    const b=bit(i);
    if(!(s.terminal&b)&&s.phase!==4)add("terminal "+i,t=>{t.terminal|=b;if(t.phase===2)t.pending|=b;});
    if(s.phase===2&&(s.pending&b)&&!(s.observed&b))add("observe "+i,t=>{t.pending&=~b;t.observed|=b;});
    // A stale notification is possible after a rolled-back epoch. In the
    // good system it is ignored; the mutant publishes stale work.
    if(s.epoch===2&&s.phase===2&&!(s.terminal&b))add("stale wake "+i,t=>{if(mutant==="stale-generation")t.pending|=b;});
   }
   if(s.phase===2&&s.observed===all)add("retire",t=>{t.phase=4;t.held=0;t.pending=0;});
   if(!next.length)sinks++;
   for(const [label,t] of next){transitions++;const id=key(t);if(!seen.has(id)){seen.add(id);queue.push({s:t,trace:[...trace,label]});}}
  }
  return{mutant,states:seen.size,transitions,sinks,violation:null};
 }
 const good=explore("none"),bad=["consume-during-prepare","leak-on-rollback","stale-generation"].map(explore);
 if(good.violation||bad.some(x=>!x.violation))throw Error(JSON.stringify({good,bad}));
 return{good,bad};
}
console.log(JSON.stringify(verifyAdmission(),null,2));
