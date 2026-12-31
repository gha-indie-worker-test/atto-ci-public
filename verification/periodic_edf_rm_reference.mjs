// Bounded model only. Run: node verification/periodic_edf_rm_reference.mjs
// Complements #821 and #567; no production or guest qualification.
function runPeriodicReference() {
  // Bounded single-core discrete preemptive reference: synchronous independent
  // periodic tasks, implicit deadlines, zero overhead, no blocking or jitter.
  // No actor leases, CONTROL/CLEANUP, hardware clock or WCET qualification.
  const assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
  const gcd=(a,b)=>b===0?a:gcd(b,a%b);
  const horizon=ts=>ts.reduce((h,t)=>h*t.period/gcd(h,t.period),1);
  function simulate(ts,mode){
    const H=horizon(ts),trace=[],jobs=[];
    for(let now=0;now<=H;now++){
      if(jobs.some(j=>j.left>0&&j.deadline<=now))return {trace,miss:now};
      if(now===H)break;
      ts.forEach((t,id)=>{if(now%t.period===0)jobs.push({id,release:now,deadline:now+t.period,period:t.period,left:t.cost});});
      const ready=jobs.filter(j=>j.left>0).sort((a,b)=>(mode==="EDF"?a.deadline-b.deadline:a.period-b.period)||a.id-b.id||a.release-b.release);
      const j=ready[0];trace.push(j?j.id:null);if(j)j.left--;
    }
    return {trace,miss:null};
  }
  // Independently reconstruct releases and service; no shared queue/comparator.
  function replay(ts,mode,result){
    const H=horizon(ts),served=ts.map(()=>0);
    if(!Array.isArray(result.trace)||result.trace.length>H)return false;
    for(let now=0;now<=H;now++){
      let missed=false;
      for(let i=0;i<ts.length;i++){
        const t=ts[i];
        if(now>0&&now%t.period===0){if(served[i]!==t.cost)missed=true;served[i]=0;}
      }
      if(missed)return result.miss===now&&result.trace.length===now;
      if(now===H)return result.miss===null&&result.trace.length===H;
      if(now>=result.trace.length)return false;
      let chosen=null,best=Infinity;
      for(let i=0;i<ts.length;i++){
        const t=ts[i];if(served[i]>=t.cost)continue;
        const priority=mode==="EDF"?(Math.floor(now/t.period)+1)*t.period:t.period;
        if(priority<best){best=priority;chosen=i;}
      }
      if(result.trace[now]!==chosen)return false;
      if(chosen!==null)served[chosen]++;
    }
    return false;
  }
  // Integer utilization test for implicit-deadline EDF.
  function edfFeasible(ts){
    const H=horizon(ts);return ts.reduce((s,t)=>s+t.cost*(H/t.period),0)<=H;
  }
  // Fixed-priority response-time recurrence under the restricted assumptions.
  function rmFeasible(ts){
    const order=ts.map((t,id)=>({...t,id})).sort((a,b)=>a.period-b.period||a.id-b.id);
    for(let i=0;i<order.length;i++){
      const t=order[i];let r=t.cost;
      for(;;){
        const next=t.cost+order.slice(0,i).reduce((s,h)=>s+Math.ceil(r/h.period)*h.cost,0);
        if(next>t.period)return false;
        if(next===r)break;
        assert(next>r,"nonmonotone RTA");r=next;
      }
    }
    return true;
  }
  const opts=[];
  for(let period=2;period<=6;period++)for(let cost=1;cost<=period;cost++)opts.push({period,cost});
  const counts={scope:"BOUNDED_SYNCHRONOUS_PERIODIC_REFERENCE_ONLY",profiles:0,simulations:0,ticks:0,edfFeasible:0,rmFeasible:0,edfOnly:0,mutationRejections:0};
  let witness=null;
  function check(ts){
    counts.profiles++;
    const edf=simulate(ts,"EDF"),rm=simulate(ts,"RM");
    for(const [mode,result] of [["EDF",edf],["RM",rm]]){
      assert(replay(ts,mode,result),"replay mismatch "+JSON.stringify({ts,mode,result}));
      assert(JSON.stringify(result)===JSON.stringify(simulate(ts,mode)),"nondeterministic simulation");
      counts.simulations++;counts.ticks+=result.trace.length;
      assert(!replay(ts,mode,{...result,trace:[null,...result.trace.slice(1)]}),"accepted fabricated idle");
      assert(!replay(ts,mode,{trace:[],miss:0}),"accepted fabricated miss");
      counts.mutationRejections+=2;
    }
    const ef=edfFeasible(ts),rf=rmFeasible(ts);
    assert((edf.miss===null)===ef,"EDF feasibility mismatch");
    assert((rm.miss===null)===rf,"RM response-time mismatch");
    assert(!rf||ef,"RM feasible but EDF infeasible");
    if(ef)counts.edfFeasible++;
    if(rf)counts.rmFeasible++;
    if(ef&&!rf){counts.edfOnly++;if(!witness)witness=ts;}
  }
  for(const a of opts)for(const b of opts){check([a,b]);for(const c of opts)check([a,b,c]);}
  assert(witness!==null,"no distinguishing workload");
  const e=simulate(witness,"EDF"),r=simulate(witness,"RM");
  assert(e.miss===null&&r.miss!==null,"policy witness");
  assert(!replay(witness,"RM",e),"accepted EDF trace as RM");
  assert(!replay(witness,"EDF",r),"accepted RM trace as EDF");
  counts.mutationRejections+=2;
  const overload=[{period:2,cost:2},{period:3,cost:1}],miss=simulate(overload,"EDF");
  assert(miss.miss!==null,"missing overload witness");
  assert(!replay(overload,"EDF",{...miss,trace:[...miss.trace,0]}),"accepted service after miss");
  counts.mutationRejections++;
  return {...counts,witness:{tasks:witness,rmMiss:r.miss,edfMiss:e.miss,horizon:horizon(witness)}};
}
console.log(JSON.stringify(runPeriodicReference()));
