// Finite one-slot/three-operation completion-history reference. No backend refinement claim.
function checkCompletionHistory() {
  // Abstract API: operations return true iff they change the slot. This is a
  // candidate trace contract, not a claim about any backend's public API.
  const table = [[1,0,0,0,0],[1,2,1,1,5],[2,2,3,4,5],[3,3,3,3,3],[4,4,4,4,4],[5,5,5,5,5]];
  const permutations = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const schedules = [];
  function endpoints(prefix, started, ended) {
    if (ended === 7) { schedules.push(prefix); return; }
    for (let i=0;i<3;i++) {
      const bit=1<<i;
      if (!(started&bit)) endpoints([...prefix,i],started|bit,ended);
      else if (!(ended&bit)) endpoints([...prefix,i+3],started,ended|bit);
    }
  }
  endpoints([],0,0);
  function allowedOrder(events, order) {
    for (let i=0;i<3;i++) for (let j=0;j<3;j++) {
      if (events.indexOf(i+3)<events.indexOf(j) && order.indexOf(i)>order.indexOf(j)) return false;
    }
    return true;
  }
  // Independent interval-walk: linearization is allowed only while invoked
  // and not returned; a response cannot occur before its effect.
  function intervalOrders(events) {
    const result=new Set();
    function visit(pos, active, done, order) {
      if (pos===6) { if (done===7) result.add(order.join("")); return; }
      for (let i=0;i<3;i++) {
        const bit=1<<i;
        if ((active&bit)&&!(done&bit)) visit(pos,active,done|bit,[...order,i]);
      }
      const event=events[pos], bit=1<<(event%3);
      if (event<3) visit(pos+1,active|bit,done,order);
      else if (done&bit) visit(pos+1,active&~bit,done,order);
    }
    visit(0,0,0,[]);
    return [...result].map(s=>[...s].map(Number));
  }
  function oracle(s,a) {
    if (a===0 && s===0) return 1;
    if (a===1 && s===1) return 2;
    if (a===2 && s===2) return 3;
    if (a===3 && s===2) return 4;
    if (a===4 && (s===1||s===2)) return 5;
    return s;
  }
  function observation(initial, ops, order, transition) {
    let s=initial, mask=0;
    for (const i of order) {
      const next=transition(s,ops[i]);
      if (s!==next) mask|=1<<i;
      s=next;
    }
    return 8*s+mask;
  }
  const equal=(a,b)=>a.size===b.size&&[...a].every(x=>b.has(x));
  const counts={schedules:schedules.length,histories:0,legalSerializations:0,observations:0,impossibleObservations:0,ignoreRealtime:0,ignoreReturn:0,ignoreFinalState:0,doubleSettlement:0};
  if (schedules.length!==90) throw Error("incomplete endpoint schedules");
  for (const events of schedules) {
    const legal=permutations.filter(p=>allowedOrder(events,p));
    const intervals=intervalOrders(events);
    if (!equal(new Set(legal.map(p=>p.join(""))),new Set(intervals.map(p=>p.join(""))))) throw Error("interval vs precedence mismatch");
    for (let s=0;s<6;s++) for (let a=0;a<5;a++) for (let b=0;b<5;b++) for (let c=0;c<5;c++) {
      const ops=[a,b,c];
      const actual=new Set(legal.map(p=>observation(s,ops,p,(v,o)=>table[v][o])));
      const expected=new Set(intervals.map(p=>observation(s,ops,p,oracle)));
      if (!equal(actual,expected)) throw Error("observable history disagreement");
      counts.histories++;
      counts.legalSerializations+=legal.length;
      counts.observations+=expected.size;
      for (let o=0;o<48;o++) {
        if (expected.has(o)) continue;
        counts.impossibleObservations++;
        if ([...expected].some(x=>(x>>3)===(o>>3))) counts.ignoreReturn++;
        if ([...expected].some(x=>(x&7)===(o&7))) counts.ignoreFinalState++;
      }
      const unordered=new Set(permutations.map(p=>observation(s,ops,p,oracle)));
      for (const o of unordered) if (!expected.has(o)) counts.ignoreRealtime++;
      // Control: a terminal slot must not accept a second settlement even
      // if the final state is unchanged (bug detectable only via return).
      for (const p of legal) {
        let state=s,mask=0;
        for (const i of p) {
          const next=oracle(state,ops[i]);
          if (next!==state || (state>=3&&ops[i]>=2)) mask|=1<<i;
          state=next;
        }
        if (!expected.has(8*state+mask)) counts.doubleSettlement++;
      }
    }
  }
  if (counts.histories!==67500 || !counts.ignoreRealtime || !counts.ignoreReturn || !counts.ignoreFinalState || !counts.doubleSettlement) throw Error("vacuous control");
  return counts;
}
console.log(JSON.stringify(checkCompletionHistory()));
