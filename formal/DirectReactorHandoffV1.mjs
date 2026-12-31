// Direct worker-to-reactor handoff: bounded state exploration, no backend source.
// Run: node formal/DirectReactorHandoffV1.mjs
// Assumes atomic transitions, three slots, two reserved queue credits, two epochs per slot.
// No real scheduler refinement, weak memory, fairness, or timing guarantee.
function verify() {
  // Bounded explicit-state reference: three slots, two reservations, two generations each.
  // Transitions are atomic abstractions, not a weak-memory implementation.
  const fresh = () => ({g:0,p:"free",r:"none",debt:false,wakes:0});
  const key = s => JSON.stringify(s);
  const fail = msg => { throw new Error(msg); };
  const actions = ["admit","park","complete","cancel","ack","claim","finish","retire"];
  function step(s,i,a,g,mutant) {
    const t=s.map(x=>({...x})), x=t[i];
    if(a==="admit") {
      if(x.p==="free" && x.g<2 && (s.filter(z=>z.p!=="free").length<2 || mutant==="over-admission")) Object.assign(x,{g:x.g+1,p:"submitting",r:"none",debt:true,wakes:0});
      return t;
    }
    if(x.p==="free" || (g!==x.g && mutant!=="stale-event")) return t;
    if(a==="park" && x.p==="submitting") {
      x.p=x.r==="none"||mutant==="lost-early-wake"?"parked":"queued";
      if(x.p==="queued") x.wakes++;
    }
    if((a==="complete"||a==="cancel") && (x.p==="submitting"||x.p==="parked") && x.r==="none") {
      x.r=a==="complete"?"ready":"cancel";
      if(a==="complete") x.debt=false;
      if(x.p==="parked"||mutant==="enqueue-before-release") {x.p="queued";x.wakes++;}
    }
    if(a==="ack" && x.r==="cancel" && mutant!=="lost-physical-ack") x.debt=false;
    if(a==="claim" && x.p==="queued") x.p="running";
    if(a==="finish" && x.p==="running" && mutant!=="blocked-finish") x.p="done";
    if(a==="retire" && x.p==="done" && (!x.debt||mutant==="premature-retire")) {
      x.p="free"; x.r="none"; x.wakes=0;
    }
    return t;
  }
  function check(s,t,i,a,g) {
    const x=s[i], y=t[i];
    if(a!=="admit" && g!==x.g && key(s)!==key(t)) fail("stale generation changed state");
    if(x.p==="submitting" && a!=="park" && y.p==="queued") fail("published before submitting worker released");
    for(const z of t) {
      if(z.p==="free" && z.debt) fail("retired with physical debt");
      if(z.p==="parked" && z.r!=="none") fail("lost terminal wake");
      if(z.wakes>1) fail("duplicate wake");
      if(["queued","running","done"].includes(z.p) && (z.r==="none"||z.wakes!==1)) fail("unearned dispatch");
      if(z.r==="ready" && z.debt) fail("ready completion retained debt");
    }
    // One queue slot reserved per live operation; capacity equals admission bound.
    if(t.filter(z=>z.p!=="free").length>2) fail("reservation overflow");
    if(t.filter(z=>z.p==="queued").length>2) fail("queue overflow");
  }
  // With admission closed, each state-changing transition decreases this rank.
  // This proves a bounded path to drain if workers and physical I/O can progress;
  // it does not prove progress under unfair scheduling or missing external receipts.
  function drainRank(s) {
    const phase={free:0,done:1,running:2,queued:3,parked:4,submitting:5};
    return s.reduce((sum,z)=>sum+phase[z.p]+Number(z.debt)+Number(z.p!=="free"&&z.r==="none"),0);
  }
  function explore(mutant, drain=false) {
    const initial=[fresh(),fresh(),fresh()], todo=[initial], seen=new Set([key(initial)]);
    let edges=0, drainStates=0, drainEdges=0, maxRank=0;
    for(let n=0;n<todo.length;n++) {
      const s=todo[n], rank=drainRank(s);
      let progress=false;
      if(drain) {
        drainStates++;
        maxRank=Math.max(maxRank,rank);
        if(rank<0||rank>14||(rank===0)!==s.every(z=>z.p==="free")) fail("invalid drain rank");
      }
      for(let i=0;i<3;i++) for(const a of actions) for(const g of [0,1,2,3]) {
        const t=step(s,i,a,g,mutant); edges++; check(s,t,i,a,g);
        if(drain && a!=="admit" && key(s)!==key(t)) {
          if(drainRank(t)>=rank) fail("nondecreasing drain transition");
          drainEdges++;
          progress=true;
        }
        if(!seen.has(key(t))) {seen.add(key(t));todo.push(t);}
      }
      if(drain && rank>0 && !progress) fail("stranded live operation");
    }
    return {states:seen.size,edges,drainStates,drainEdges,maxRank};
  }
  const result=explore("",true);
  const controls={};
  const expected={
    "lost-early-wake":"lost terminal wake",
    "enqueue-before-release":"published before submitting worker released",
    "premature-retire":"retired with physical debt",
    "stale-event":"stale generation changed state",
    "over-admission":"reservation overflow",
    "lost-physical-ack":"stranded live operation",
    "blocked-finish":"stranded live operation"
  };
  if(result.states!==7839 || result.edges!==752544 || result.drainStates!==7839 || result.drainEdges!==21240 || result.maxRank!==14) fail("unexpected exploration census");
  for(const m of Object.keys(expected)) {
    let rejected=false;
    try {explore(m,m==="lost-physical-ack"||m==="blocked-finish");} catch(e) {if(e.message!==expected[m]) fail("unexpected mutant failure: "+m+": "+e.message);rejected=true;controls[m]=e.message;}
    if(!rejected) fail("mutant survived: "+m);
  }
  return {...result,controls};
}
console.log(JSON.stringify(verify()));
