// Bounded reference, not a proof of arbitrary isolation or distributed runtime.
function explore(mutant="none") {
  // Two transactions read both on-call actors and write distinct actors.
  // A conservative exclusive reservation on the entire read set prevents write skew.
  // State: on-call mask, incarnation mask, phase0, phase1, prepared generation0/1,
  // committed publication mask, subscriber seen mask, subscriber effect counts,
  // coordinator online. Durable fields survive the crash transition.
  const init=[3,0,0,0,-1,-1,0,0,0,0,1];
  const seen=new Map([[init.join(","),0]]), queue=[{s:init,parent:-1,label:"start"}];
  let edges=0, staleChecks=0, overlapChecks=0, duplicateChecks=0, blockedReads=0;
  let bothAborted=false, commitPublished=false, recoveredPrepared=false, independentRotation=false;
  for(let k=0;k<queue.length;k++){
    const {s}=queue[k], [mask,g,p0,p1,g0,g1,pub,received,c0,c1,online]=s;
    const phase=[p0,p1], captured=[g0,g1], counts=[c0,c1];
    const active=phase.map(x=>x===1||x===2);
    let why=mask===0?"write skew: both actors off call":
      active.every(Boolean)&&mutant!=="no_reservation"?"overlapping exclusive reservations":
      [0,1].some(i=>(pub&(1<<i))&&phase[i]!==3)?"publication before applied commit":
      [0,1].some(i=>counts[i]!==((received>>i)&1))?"duplicate subscriber effect":
      (received&~pub)!==0?"subscriber consumed unpublished event":"";
    if(why){
      let trace=[];for(let j=k;j>0;j=queue[j].parent)trace.push(queue[j].label);
      return {mutant,why,trace:trace.reverse()};
    }
    bothAborted ||= phase.every(x=>x===4);
    commitPublished ||= received!==0;
    recoveredPrepared ||= !online&&active.some(Boolean);
    independentRotation ||= g===1||g===2;
    const add=(t,label)=>{
      edges++;
      // The fencing invariant is a transition invariant, not a check of
      // later generations: takeover does not erase already-prepared work.
      if(label.startsWith("prepare ")&&t[4+Number(label[8])]!==g){
        let trace=[label];for(let j=k;j>0;j=queue[j].parent)trace.push(queue[j].label);
        return {mutant,why:"stale generation admitted at resource",trace:trace.reverse()};
      }
      let key=t.join(",");if(!seen.has(key)){seen.set(key,queue.length);queue.push({s:t,parent:k,label})}
    };
    const next=(idx,v,label)=>{let t=s.slice();t[idx]=v;return add(t,label)};
    next(10,1-online,online?"crash":"recover");
    // At most one generation increment per actor; independent resource-side epoch.
    for(let i=0;i<2;i++)if(!(g&(1<<i)))next(1,g|(1<<i),"rotate actor "+i);
    if(active.some(Boolean))blockedReads++; // transactional read admission would block
    if(!online)continue;
    for(let i=0;i<2;i++){
      let bit=1<<i;
      if(phase[i]===0){
        next(2+i,4,"abort "+i);
        for(let token=0;token<4;token++){
          if(token!==g){staleChecks++;if(mutant!=="stale_fence")continue}
          if(active[1-i]){overlapChecks++;if(mutant!=="no_reservation")continue}
          if(mask!==3)continue;
          let t=s.slice();t[2+i]=1;t[4+i]=token;
          let fail=add(t,"prepare "+i+" token "+token);if(fail)return fail;
        }
      }
      if(phase[i]===1){
        next(2+i,4,"abort prepared "+i);
        next(2+i,2,"decide commit "+i);
      }
      if(phase[i]===2){
        let t=s.slice();t[0]=mask&~bit;t[2+i]=3;add(t,"apply "+i);
      }
      if(!(pub&bit)&&(phase[i]===3||mutant==="early_publish"&&phase[i]===2))next(6,pub|bit,"publish "+i);
      if(pub&bit){
        if(received&bit){duplicateChecks++;if(mutant!=="duplicate_effect")continue}
        let t=s.slice();t[7]=received|bit;t[8+i]++;add(t,"deliver "+i);
      }
    }
  }
  if(mutant!=="none")throw Error("undetected "+mutant);
  if(!bothAborted||!commitPublished||!recoveredPrepared||!independentRotation||!staleChecks||!overlapChecks||!duplicateChecks||!blockedReads)throw Error("vacuous coverage");
  return {mutant,states:seen.size,edges,staleChecks,overlapChecks,duplicateChecks,blockedReads,bothAborted,commitPublished,recoveredPrepared,independentRotation};
}
const results=[explore(),...['no_reservation','stale_fence','early_publish','duplicate_effect'].map(explore)];
if(results[0].states!==830||results[0].edges!==1828||results.slice(1).some(x=>!x.why))throw Error('unexpected model result');
console.log(JSON.stringify(results,null,2));
