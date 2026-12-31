// HOST_ONLY: finite quorum-set intersection, not a consensus or reconfiguration implementation.
function quorumModel(){
  const old=0b00111,newer=0b11100;
  const pop=x=>{let n=0;for(;x;x&=x-1)n++;return n;};
  const majority=(q,m)=>pop(q&m)>=2;
  const allowed=(q,phase)=>phase===0?((q&~old)===0&&majority(q,old)):phase===1?majority(q,old)&&majority(q,newer):((q&~newer)===0&&majority(q,newer));
  const sets=[0,1,2].map(p=>Array.from({length:32},(_,q)=>q).filter(q=>allowed(q,p)));
  let pairs=0,disjoint=0;
  for(const [a,b] of [[0,0],[0,1],[1,1],[1,2],[2,2]])for(const x of sets[a])for(const y of sets[b]){pairs++;if(!(x&y))disjoint++;}
  // A skipped joint phase allows two disjoint majorities, a counterexample to the intersection premise.
  const skipped=[];for(const x of sets[0])for(const y of sets[2])if(!(x&y))skipped.push([x,y]);
  // Distinct candidates in a single term/configuration require disjoint votes when each identity votes once.
  let voteAssignments=0,dualWins=0,mutantDualWins=0;
  for(let a=0;a<32;a++)for(let b=0;b<32;b++){
    if(allowed(a,1)&&allowed(b,1)){
      mutantDualWins++;
      if(!(a&b))dualWins++;
    }
    if(!(a&b))voteAssignments++;
  }
  if(disjoint||dualWins||!skipped.length||!mutantDualWins)throw Error("quorum intersection or negative control failed");
  return {pairs,disjoint,jointQuorums:sets[1].length,oldQuorums:sets[0].length,newQuorums:sets[2].length,voteAssignments,dualWins,skipJointCounterexamples:skipped.length,doubleVoteCounterexamples:mutantDualWins,example:skipped[0]};
}
console.log(JSON.stringify(quorumModel()));

// Exhaustive host-only sweep: all nonempty old/new membership sets over five identities.
// Adjacent-phase intersection is not a proof of consensus or log completeness.
function membershipSweep() {
  const limit=32;
  const pop=x=>{let n=0;for(;x;x&=x-1)n++;return n;};
  const majority=(votes,members,weak=false)=>pop(votes&members)>=(weak?Math.ceil(pop(members)/2):Math.floor(pop(members)/2)+1);
  const sets=(old,next,phase,mutant="none")=>{
    const membership=phase===0?old:phase===2?next:old|next;
    return Array.from({length:limit-1},(_,i)=>i+1).filter(q=>{
      if(q&~membership)return false;
      const a=majority(q,old,mutant==="weak-majority"),b=majority(q,next,mutant==="weak-majority");
      return phase===0?a:phase===2?b:(mutant==="drop-old"?b:mutant==="drop-new"?a:a&&b);
    });
  };
  const transitions=[[0,0],[0,1],[1,1],[1,2],[2,2]];
  const result={configPairs:0,quorumPairs:0,violations:0,mutantWitnesses:{}};
  for(let old=1;old<limit;old++)for(let next=1;next<limit;next++){
    result.configPairs++;
    const good=[0,1,2].map(p=>sets(old,next,p));
    if(good.some(q=>!q.length))throw Error("empty quorum family");
    for(const [a,b] of transitions)for(const x of good[a])for(const y of good[b]){
      result.quorumPairs++;
      if(!(x&y))result.violations++;
    }
    for(const mutant of ["weak-majority","drop-old","drop-new"]){
      if(result.mutantWitnesses[mutant])continue;
      const bad=[0,1,2].map(p=>sets(old,next,p,mutant));
      for(const [a,b] of transitions)for(const x of bad[a])for(const y of bad[b]){
        if(!(x&y)&&!result.mutantWitnesses[mutant])result.mutantWitnesses[mutant]={old,next,phases:[a,b],quorums:[x,y]};
      }
    }
  }
  if(result.configPairs!==961||result.violations!==0||Object.keys(result.mutantWitnesses).length!==3)throw Error("membership sweep failed");
  return result;
}
console.log(JSON.stringify(membershipSweep()));
