// Source-free bounded model. Not guest or physical NUMA evidence.
function checkNumaModel() {
  const fail = (msg) => { throw new Error(msg); };
  const bits = m => [0,1].filter(n => (m & (1<<n)) !== 0);
  function admit(t,p,node) {
    const allowed=t.grant;
    if(!(t.mem & allowed)) return null;
    if(p!=="auto" && !bits(allowed).includes(node)) return null;
    const eligible=t.cpu & t.mem & allowed;
    if(p==="strict") return t.physical && (eligible & (1<<node)) ? node : null;
    if(p==="preferred" && (eligible & (1<<node))) return node;
    return bits(t.cpu & allowed)[0] ?? null;
  }
  let admissionCases=0;
  for(let grant=0;grant<4;grant++) for(let cpu=0;cpu<4;cpu++) for(let mem=0;mem<4;mem++) for(const physical of [false,true]) {
    const t={grant,cpu,mem,physical};
    for(const policy of ["auto","preferred","strict"]) for(const node of [0,1]) {
      const v=admit(t,policy,node);
      const has=(m,n)=>bits(m).includes(n);
      if(v!==null && (!(grant&mem)||!has(grant,v)||!has(cpu,v))) fail("unauthorized execution");
      if(policy!=="auto"&&!has(grant,node)&&v!==null) fail("unauthorized preferred/strict request");
      if(policy==="strict" && ((v!==null)!==(physical&&has(grant,node)&&has(cpu,node)&&has(mem,node)))) fail("strict admission equivalence");
      if(policy==="strict"&&v!==null&&v!==node) fail("strict fallback");
      if(policy==="preferred"&&has(grant,node)&&has(cpu,node)&&has(mem,node)&&v!==node) fail("preferred ignored");
      admissionCases++;
    }
  }
  // Bounded abstract protocol: 2 workers, 2 nodes, one actor, cap 1 or 2.
  // Physical topology change disables strict admissions and fences future
  // leases; in-flight segments may retire but are not migrated.
  function explore(strict,cap,mutant) {
    const initial={epoch:0,allowed:3,stop:false,live:[null,null],retired:0};
    const key=s=>JSON.stringify(s);
    const seen=new Set([key(initial)]), queue=[initial]; let edges=0;
    const validate=s=>{
      if(s.live.filter(x=>x!==null).length>cap) fail("carrier cap");
      if(strict&&s.live[1]!==null) fail("strict remote execution");
      if(s.live.some(x=>x!==null&&x>s.epoch)) fail("future lease");
    };
    for(let i=0;i<queue.length;i++){
      const s=queue[i]; validate(s);
      const next=[];
      for(const w of [0,1]){
        // Attempts include stale generation after topology reconfiguration.
        for(let generation=0;generation<=s.epoch;generation++){
          const permitted=!s.stop&&s.live[w]===null&&s.live.filter(x=>x!==null).length<cap&&
            (mutant==="stale"||generation===s.epoch)&&!!(s.allowed&(1<<w))&&
            (!strict||w===0||mutant==="remote");
          if(permitted){
            if(generation!==s.epoch) fail("stale lease admitted");
            const live=s.live.slice();live[w]=generation;next.push({...s,live});
          }
        }
        if(s.live[w]!==null){
          const live=s.live.slice();live[w]=null;next.push({...s,live,retired:Math.min(2,s.retired+1)});
        }
      }
      if(s.epoch<2) for(let allowed=0;allowed<4;allowed++){
        next.push({...s,epoch:s.epoch+1,allowed,stop:s.stop||(strict&&!(allowed&1))});
      }
      if(!s.stop)next.push({...s,stop:true});
      for(const n of next){edges++;validate(n);const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n);}}
    }
    return {states:seen.size,edges};
  }
  let states=0,edges=0;
  for(const strict of [false,true]) for(const cap of [1,2]){const r=explore(strict,cap,"none");states+=r.states;edges+=r.edges;}
  let mutants=0;
  for(const m of ["stale","remote"]){let caught=false;try{explore(true,2,m);}catch(e){caught=true;}if(!caught)fail("mutation survived: "+m);mutants++;}
  return {admissionCases,states,edges,mutants};
}
console.log(JSON.stringify(checkNumaModel()));
