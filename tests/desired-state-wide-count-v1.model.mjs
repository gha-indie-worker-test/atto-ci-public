// Candidate finite reference model; not a compiler or runtime implementation.
// Run: node --test tests/desired-state-reconcile-v1.test.mjs
// Domain: one deployment, 0..3 desired/actual replicas, three independently bounded
// monotone counters (desired generation, observed lifecycle revision, leader epoch).
// A single delayed unit plan can be discarded or replayed. Apply is abstractly atomic.
// Environment can change desired count, actual count or leader independently.
// Conditional convergence assumes no further disturbances, enough revision capacity,
// fresh observations and successful admitted actions. No distributed store, real
// actors, scheduler fairness, crash durability, multi-resource or guest proof.
// A production store must validate fences at the lifecycle authority, not only at read.
function verify(){
  const MAX=3, LIMIT=3;
  const check=(b,msg)=>{if(!b)throw Error(msg)};
  const delta=(d,a)=>Math.sign(d-a);
  const plan=s=>s.d===s.a?null:{g:s.g,r:s.r,e:s.e,d:s.d,a:s.a,delta:delta(s.d,s.a)};
  const key=s=>JSON.stringify(s);
  function admit(s,p,omit=""){
    return p!==null && (omit==="generation"||p.g===s.g) &&
      (omit==="observation"||p.r===s.r) && (omit==="epoch"||p.e===s.e) &&
      p.delta!==0 && s.a+p.delta>=0 && s.a+p.delta<=MAX && s.r<LIMIT;
  }
  function apply(s,p,omit=""){
    return admit(s,p,omit)?{...s,a:s.a+p.delta,r:s.r+1,p:null}:{...s,p:null};
  }
  const queue=[],seen=new Set(),mutants={generation:0,observation:0,epoch:0};
  const push=s=>{const k=key(s);if(!seen.has(k)){seen.add(k);queue.push(s)}};
  for(let d=0;d<=MAX;d++)for(let a=0;a<=MAX;a++)push({d,a,g:0,r:0,e:0,p:null});
  let transitions=0,accepted=0,rejected=0,converged=0,duplicateDenials=0,fixedPoints=0;
  const edge=s=>{transitions++;push(s)};
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    check(s.a>=0&&s.a<=MAX&&s.d>=0&&s.d<=MAX,"quota");
    if(s.p===null&&plan(s)!==null)edge({...s,p:plan(s)});
    if(s.d===s.a){check(plan(s)===null,"fixed point");fixedPoints++}
    if(s.g<LIMIT)for(let d=0;d<=MAX;d++)if(d!==s.d)edge({...s,d,g:s.g+1});
    if(s.r<LIMIT)for(const a of [s.a-1,s.a+1])if(a>=0&&a<=MAX)edge({...s,a,r:s.r+1});
    if(s.e<LIMIT)edge({...s,e:s.e+1});
    if(s.p!==null){
      const p=s.p;
      const expected=p.g===s.g&&p.r===s.r&&p.e===s.e&&s.r<LIMIT;
      const next=apply(s,p);
      if(expected){
        check(p.d===s.d&&p.a===s.a,"snapshot coherence");
        check(Math.abs(s.d-next.a)===Math.abs(s.d-s.a)-1,"rank");
        check(next.r===s.r+1,"revision");
        check(!admit(next,p),"duplicate accepted");duplicateDenials++;accepted++;
      }else{
        check(next.a===s.a&&next.r===s.r,"stale mutation");rejected++;
        for(const m of Object.keys(mutants))if(admit(s,p,m))mutants[m]++;
      }
      edge(next);edge({...s,p:null});
    }
    if(LIMIT-s.r>=Math.abs(s.d-s.a)){
      let t={...s,p:null},bound=Math.abs(s.d-s.a);
      for(let j=0;j<bound;j++)t=apply(t,plan(t));
      check(t.d===t.a&&plan(t)===null,"conditional convergence");converged++;
    }
  }
  check(accepted>0&&rejected>0&&fixedPoints>0&&converged>0,"vacuous");
  for(const [m,n] of Object.entries(mutants))check(n>0,"undetected mutation "+m);
  return {states:seen.size,transitions,accepted,rejected,duplicateDenials,fixedPoints,conditionalConvergenceStates:converged,mutants};
}
console.log(JSON.stringify(verify()));
