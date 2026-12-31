// Bounded Raft leader-completeness reference, not a consensus implementation.
// Fixed three voters, four serialized terms, one stable append per term, full-log
// replication from genesis. No network, stale-RPC, concurrent election, or liveness proof.
function explore(mode="correct"){
  // Fixed three voters, four serialized election terms, at most one append per
  // term. Logs carry unique term-tagged entries. All modeled writes are stable.
  const start={term:0,leader:-1,logs:[[],[],[]],commit:[]};
  const key=s=>JSON.stringify(s);
  const nodes=[{s:start,prev:-1,action:"initial"}],seen=new Set([key(start)]);
  let edges=0, elections=0, commits=0, priorReplicas=0, bad=null;
  function prefix(a,b){return a.length<=b.length&&a.every((v,i)=>v===b[i])}
  function newer(a,b){const x=a.at(-1)??0,y=b.at(-1)??0;return x>y||(x===y&&a.length>=b.length)}
  function add(s,prev,action){
    edges++;
    if(s.leader>=0&&!prefix(s.commit,s.logs[s.leader])){
      const trace=[action];while(prev>=0){trace.push(nodes[prev].action);prev=nodes[prev].prev}
      bad={error:"elected leader lost committed prefix",trace:trace.reverse(),state:s};return;
    }
    const k=key(s);if(!seen.has(k)){seen.add(k);nodes.push({s,prev,action})}
  }
  for(let i=0;i<nodes.length&&!bad;i++){
    const s=nodes[i].s,{term,leader,logs,commit}=s;
    if(term<4)for(let cand=0;cand<3&&!bad;cand++){
      const eligible=logs.filter(log=>mode==="ignore_freshness"||newer(logs[cand],log)).length;
      if(eligible>=2){elections++;add({term:term+1,leader:cand,logs,commit},i,`elect ${cand} term ${term+1}`)}
    }
    if(bad||leader<0)continue;
    const log=logs[leader];
    if(log.at(-1)!==term){
      const next=logs.slice();next[leader]=[...log,term];
      add({...s,logs:next},i,`append term ${term} at ${log.length+1}`);
    }
    for(let peer=0;peer<3&&!bad;peer++){
      if(peer===leader)continue;
      // Full leader log sent from the genesis match. A matching shorter
      // prefix does not truncate a follower's suffix.
      if(prefix(log,logs[peer]))continue;
      const next=logs.slice();next[peer]=log;
      if(log.length&&log.at(-1)<term)priorReplicas++;
      add({...s,logs:next},i,`replicate leader ${leader} to ${peer}`);
    }
    for(let n=commit.length+1;n<=log.length&&!bad;n++){
      if(mode!=="old_term_commit"&&log[n-1]!==term)continue;
      const candidate=log.slice(0,n),support=logs.filter(l=>prefix(candidate,l)).length;
      if(support>=(mode==="minority_commit"?1:2)){
        commits++;add({...s,commit:candidate},i,`commit prefix ${candidate.join(",")} with ${support} replicas`);
      }
    }
  }
  return {states:nodes.length,edges,elections,commits,priorReplicas,bad};
}
function verify(){
  const baseline=explore();
  if(baseline.bad||!baseline.commits||!baseline.priorReplicas||!baseline.elections)throw Error("baseline or coverage failure");
  const mutants={};
  for(const mode of ["ignore_freshness","old_term_commit","minority_commit"]){
    const r=explore(mode);if(!r.bad)throw Error("undetected "+mode);mutants[mode]=r.bad;
  }
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
