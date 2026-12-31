// Full Atto only. One COW publication, two new pages; asynchronous persist order.
// Atomic sectors and fresh pages assumed, no filesystem or B+ tree implementation claim.
function cowCrashModel(mutant=""){
  // One publication. Root sector atomic, data pages atomic and fresh, no checksum or torn-sector claim.
  const init={phase:0,disk:0,pending:0,root:0,rootPending:false,old:true,acked:false};
  const queue=[init],seen=new Set([JSON.stringify(init)]);
  let transitions=0,crashes=0,oldRecoveries=0,newRecoveries=0,ackRecoveries=0;
  const fail=m=>{throw Error(m)};
  function crash(s){
    crashes++;
    if(s.root===0){if(!s.old)fail("reachable old pages reclaimed");if(s.acked)fail("acknowledged update lost");oldRecoveries++;}
    else {if(s.disk!==3)fail("root exposes incomplete new pages");newRecoveries++;if(s.acked)ackRecoveries++;}
  }
  function successors(s){
    const out=[];const push=t=>out.push({...s,...t});
    // Any submitted data page or submitted root can persist independently.
    for(const bit of [1,2])if(s.pending&bit)push({disk:s.disk|bit,pending:s.pending&~bit});
    if(s.rootPending)push({root:1,rootPending:false});
    switch(s.phase){
      case 0:push({phase:1,pending:s.pending|1});break;
      case 1:push({phase:2,pending:s.pending|2});break;
      case 2:if(s.disk===3||mutant==="skip-data-barrier")push({phase:3});break;
      case 3:push({phase:4,rootPending:true,old:mutant==="early-reclaim"?false:s.old});break;
      case 4:if(s.root===1||mutant==="early-ack")push({phase:5,acked:true});break;
      case 5:push({phase:6,old:false});break;
    }
    return out;
  }
  for(let i=0;i<queue.length;i++){const s=queue[i];crash(s);for(const t of successors(s)){transitions++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t);}}}
  if(!oldRecoveries||!newRecoveries||!ackRecoveries)fail("vacuous recovery");
  return {states:seen.size,transitions,crashes,oldRecoveries,newRecoveries,ackRecoveries};
}
function main(){const result=cowCrashModel();const mutants={"skip-data-barrier":"root exposes incomplete new pages","early-ack":"acknowledged update lost","early-reclaim":"reachable old pages reclaimed"};for(const [m,expected] of Object.entries(mutants)){let caught=false;try{cowCrashModel(m)}catch(e){if(e.message!==expected)throw e;caught=true;}if(!caught)throw Error("undetected "+m);}return {...result,mutants:3,evidence:"BOUNDED_ABSTRACT_PERSISTENCE_ONLY"}}
console.log(JSON.stringify(main()));
