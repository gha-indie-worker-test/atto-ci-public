// MODEL ONLY: one durable certificate slot, not a live consensus implementation.
const result = (function run() {
  // Bounded non-equivocating certificate protocol; NOT a model of Raft.
  // One decision domain, two participant receipts, two coordinator incarnations.
  // Voter persistence and resource-side knowledge of the current fencing epoch are assumptions.
  // A partition is either fully healed or a contiguous split (symmetric voter identities).
  function explore(n, defect="none") {
    const all=(1<<n)-1, quorum=(n>>1)+1;
    const count=x=>{let c=0;while(x){x&=x-1;c++}return c};
    // [split (0 healed), leader (0 A / 1 B), online mask, receipts,
    //  durable commit votes, durable abort votes, durable decision,
    //  applied participants, outbox, violation evidence]
    const initial=[0,0,3,0,0,0,0,0,0,0];
    const q=[{s:initial,p:-1,e:"initial"}], seen=new Set([initial.join(",")]);
    let edges=0;
    const coverage={};
    for(let i=0;i<q.length;i++){
      const {s}=q[i], [split,leader,online,receipts,cv,av,decision,applied,outbox,fault]=s;
      const c=count(cv),a=count(av);
      const why=fault===1?"minority journal publication":fault===2?"stale coordinator published":fault===3?"stale coordinator applied":
        (cv&av)?"voter equivocation":c>=quorum&&a>=quorum?"conflicting durable quorums":
        cv&&receipts!==3?"commit vote without complete preparation":
        decision===1&&c<quorum||decision===2&&a<quorum?"journal lacks durable quorum":
        applied&&decision!==1?"application without durable commit":
        outbox&&(decision!==1||applied!==3)?"publication before complete application":"";
      if(why){
        const trace=[];for(let j=i;j>=0;j=q[j].p)trace.push(q[j].e);
        return {n,defect,why,trace:trace.reverse(),state:s};
      }
      const hit=e=>coverage[e]=(coverage[e]||0)+1;
      const add=(e,updates)=>{
        const t=s.slice();for(const [k,v] of updates)t[k]=v;
        edges++;hit(e);const key=t.join(",");
        if(!seen.has(key)){seen.add(key);q.push({s:t,p:i,e})}
      };
      const reach=k=>split===0?all:k===0?(1<<split)-1:all^((1<<split)-1);
      for(let p=0;p<n;p++)if(p!==split)add(p?"partition":"heal",[[0,p]]);
      for(let k=0;k<2;k++)add(online&(1<<k)?"crash coordinator":"restart coordinator",[[2,online^(1<<k)]]);
      if(leader===0&&(online&2)&&count(reach(1))>=quorum&&(!(online&1)||count(reach(0))<quorum))
        add("elect successor",[[1,1]]);
      if(!decision)for(const b of [1,2])if(!(receipts&b))add("authenticate durable receipt",[[3,receipts|b]]);
      // Vote collection is abstract: any non-equivocating voter on the leader's side may
      // durably accept a value. Deliberately no progress claim for divided votes.
      for(let k=0;k<2;k++)if(online&(1<<k)){
        const reachable=reach(k), majority=count(reachable)>=quorum, current=k===leader;
        if(!decision&&current){
          for(let b=1;b<=all;b<<=1)if(reachable&b){
            if(!(cv&b)&&(!(av&b)||defect==="equivocate")&&(receipts===3||defect==="missing_receipt"))
              add("persist commit vote",[[4,cv|b]]);
            if(!(av&b)&&(!(cv&b)||defect==="equivocate"))
              add("persist abort vote",[[5,av|b]]);
          }
        }
        for(const [d,votes] of [[1,cv],[2,av]]){
          if(decision||count(votes&reachable)<quorum&&!(defect==="minority_journal"&&count(votes&reachable)>0))continue;
          if(current||defect==="stale_journal"){
            if(k===1&&leader===1)hit("successor discovers quorum");
            add("durably publish decision",[[6,d],[9,!majority||count(votes&reachable)<quorum?1:!current?2:0]]);
          }else hit("reject stale journal");
        }
        if(decision===1){
          for(const b of [1,2])if(!(applied&b)){
            if(current||defect==="stale_apply")add("apply participant",[[7,applied|b],[9,current?0:3]]);
            else hit("reject stale apply");
          }
          if(current&&!outbox&&(applied===3||defect==="early_outbox"))add("publish committed outbox",[[8,1]]);
        }
      }
      if(decision&&leader===1)hit("decision survives takeover");
      if(!decision&&c>=quorum&&!(online&1))hit("durable quorum survives coordinator crash before journal");
      if(!decision&&c>0&&a>0&&c<quorum&&a<quorum)hit("divided votes may block");
    }
    if(defect!=="none")throw Error("undetected "+defect+" n="+n);
    for(const e of ["partition","heal","elect successor","successor discovers quorum","decision survives takeover","reject stale journal","reject stale apply","durable quorum survives coordinator crash before journal","divided votes may block","publish committed outbox"])
      if(!coverage[e])throw Error("unreachable "+e);
    return {n,defect,states:q.length,edges,coverage};
  }
  const results=[];
  for(const n of [3,5]){
    results.push(explore(n));
    for(const d of ["equivocate","missing_receipt","minority_journal","stale_journal","stale_apply","early_outbox"]){
      const bad=explore(n,d);if(!bad.why)throw Error("missing counterexample");results.push(bad);
    }
  }
  return results;
})();
console.log(JSON.stringify(result,null,2));
