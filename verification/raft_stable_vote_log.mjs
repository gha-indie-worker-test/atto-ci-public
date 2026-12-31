// Five fixed voters, one term, two candidates, one replicated entry.
// Product of independent local crash/restart histories; no membership changes,
// log conflicts, leader completeness, commit-index algorithm, or liveness.
function localVotes(mutant) {
  // durable vote, volatile vote, externally observed grants (bitmask).
  const initial = [0, 0, 0];
  const q = [{s: initial, trace: []}];
  const seen = new Set([initial.join(",")]);
  for (let i = 0; i < q.length; i++) {
    const {s,trace} = q[i];
    const [d,v,g] = s;
    function add(next, action) {
      const key = next.join(",");
      if (!seen.has(key)) { seen.add(key); q.push({s:next,trace:[...trace,action]}); }
    }
    for (const candidate of [1,2]) {
      if (!v && !d) add([d,candidate,g],`choose ${candidate}`);
      if (v === candidate && (!d || d === candidate)) add([candidate,v,g],`persist ${candidate}`);
      if (v === candidate && (d === candidate || mutant === "early_vote_reply"))
        add([d,v,g|candidate],`grant ${candidate}`);
    }
    const durable = mutant === "forget_vote" ? 0 : d;
    add([durable,durable,g],"crash/restart");
  }
  return q;
}
function localLogs(mutant) {
  // one entry: durable, volatile, observed successful append reply.
  const q = [{s:[0,0,0],trace:[]}];
  const seen = new Set(["0,0,0"]);
  for (let i=0;i<q.length;i++) {
    const {s,trace}=q[i];
    const [d,v,a]=s;
    function add(next,action) {
      const key=next.join(",");
      if (!seen.has(key)) { seen.add(key); q.push({s:next,trace:[...trace,action]}); }
    }
    if (!v) add([d,1,a],"append volatile entry");
    if (v && !d) add([1,1,a],"persist entry");
    if (v && (d || mutant === "early_append_reply")) add([d,v,1],"reply success");
    const durable=mutant==="forget_log"?0:d;
    add([durable,durable,a],"crash/restart");
  }
  return q;
}
function product(locals, predicate) {
  let checked=0, witness=null, positive=0;
  function visit(nodes) {
    if (witness) return;
    if (nodes.length===5) {
      checked++;
      const result=predicate(nodes.map(n=>n.s));
      if (result.positive) positive++;
      if (result.bad) witness=nodes.map(n=>({state:n.s,trace:n.trace}));
      return;
    }
    for (const local of locals) visit([...nodes,local]);
  }
  visit([]);
  return {localStates:locals.length,checked,positive,witness};
}
function voteCheck(mutant) {
  return product(localVotes(mutant),states=>{
    const a=states.filter(s=>s[2]&1).length;
    const b=states.filter(s=>s[2]&2).length;
    return {positive:a>=3||b>=3,bad:a>=3&&b>=3};
  });
}
function logCheck(mutant) {
  return product(localLogs(mutant),states=>{
    const ack=states.filter(s=>s[2]).length;
    const durable=states.filter(s=>s[0]).length;
    return {positive:ack>=3,bad:ack>=3&&durable<3};
  });
}
function verify() {
  const votes=voteCheck("none"), logs=logCheck("none");
  if(votes.witness||logs.witness||!votes.positive||!logs.positive) throw Error("baseline or coverage failure");
  const mutants={early_vote_reply:voteCheck("early_vote_reply"),forget_vote:voteCheck("forget_vote"),early_append_reply:logCheck("early_append_reply"),forget_log:logCheck("forget_log")};
  for(const [k,v] of Object.entries(mutants)) if(!v.witness) throw Error("undetected "+k);
  return {votes,logs,mutants};
}
console.log(JSON.stringify(verify(),null,2));
