// Candidate reference: CPU fairness conditional on CPU dispatch opportunities, I/O FIFO conditional on independent reactor service opportunities. No wall-clock, preemption or runtime proof.
function explore(fault=""){
  // Three fixed CPU actors and an independent FIFO reactor. A logical CPU
  // round ends at a bounded quantum; reactor service has its own progress clock.
  // Environment events can arrive arbitrarily between logical rounds.
  const initial={cursor:0,actors:[0,1,2].map(()=>({ready:true,wait:0})),io:[]};
  const key=s=>JSON.stringify(s), cp=s=>JSON.parse(key(s));
  const ops=[{kind:"cpu",i:0},{kind:"io",i:0},{kind:"arrive",i:0}];
  for(let i=0;i<3;i++)for(const kind of ["sleep","wake"])ops.push({kind,i});
  const pick=s=>{for(let j=0;j<3;j++){let i=(s.cursor+j)%3;if(s.actors[i].ready)return i;}return -1;};
  function step(s,o){
    const n=cp(s);
    if(o.kind==="arrive"){
      if(n.io.length<2)n.io.push(0);
    }else if(o.kind==="io"){
      // Service at most one oldest request on an independent reactor turn.
      if(n.io.length&&!(fault==="cpu_gates_io"&&n.actors.some(a=>a.ready))){
        if(fault==="lifo_io")n.io.pop();else n.io.shift();
      }
      n.io=n.io.map(x=>x+1);
    }else if(o.kind==="cpu"){
      const chosen=fault==="fixed_priority"?s.actors.findIndex(a=>a.ready):pick(s);
      if(chosen>=0){
        n.cursor=fault==="stuck_cursor"?s.cursor:(chosen+1)%3;
        for(let i=0;i<3;i++)if(n.actors[i].ready)n.actors[i].wait=i===chosen?0:n.actors[i].wait+1;
      }
    }else if(o.kind==="sleep"&&n.actors[o.i].ready){
      n.actors[o.i]={ready:false,wait:0};
    }else if(o.kind==="wake"&&!n.actors[o.i].ready){
      n.actors[o.i]={ready:true,wait:fault==="bad_wake_age"?3:0};
    }
    return n;
  }
  function verify(s,o,n){
    const assert=(ok,msg)=>{if(!ok)throw Error(msg+" "+JSON.stringify({s,o,n}));};
    assert(n.cursor>=0&&n.cursor<3,"invalid cursor");
    assert(n.actors.every(a=>a.wait>=0&&a.wait<=2&&(a.ready||a.wait===0)),"continuous runnable actor exceeded two missed dispatches");
    assert(n.io.length<=2&&n.io.every(age=>age>=0&&age<=1),"accepted reactor request exceeded two service opportunities");
    if(o.kind==="io"){
      assert(key(n.actors)===key(s.actors)&&n.cursor===s.cursor,"reactor mutated CPU schedule");
      assert(key(n.io)===key(s.io.slice(1).map(x=>x+1)),"reactor did not drain oldest independently");
    }else if(o.kind!=="arrive")assert(key(s.io)===key(n.io),"CPU or lifecycle turn changed reactor queue");
    if(o.kind==="cpu"){
      const i=pick(s);
      if(i>=0){
        assert(n.cursor===(i+1)%3,"dispatch cursor not advanced");
        assert(n.actors[i].wait===0,"selected actor not served");
      }
    }
    if(o.kind==="arrive"&&s.io.length===2)assert(key(s)===key(n),"full reactor queue admitted event");
  }
  const states=[initial],seen=new Set([key(initial)]),w=new Set();let edges=0;
  for(let j=0;j<states.length;j++)for(const o of ops){
    const s=states[j],n=step(s,o);verify(s,o,n);edges++;
    if(n.actors.some(a=>a.wait===2))w.add("tight_cpu_wait");
    if(o.kind==="io"&&s.io.length&&s.actors.every(a=>a.ready))w.add("reactor_progress_under_cpu_load");
    if(o.kind==="io"&&s.io.length&&s.actors.every(a=>!a.ready))w.add("reactor_progress_cpu_idle");
    if(o.kind==="arrive"&&s.io.length===2)w.add("full_rejection");
    if(o.kind==="io"&&s.io.length===2&&s.io[0]>s.io[1])w.add("oldest_first");
    if(o.kind==="wake"&&!s.actors[o.i].ready)w.add("wake");
    const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n);}
  }
  if(w.size!==6)throw Error("missing coverage "+JSON.stringify([...w]));
  return {states:states.length,transitions:edges,witnesses:[...w].sort()};
}
function run(){
 const r=explore(),mutants={};
 for(const f of ["fixed_priority","stuck_cursor","cpu_gates_io","lifo_io","bad_wake_age"]){
   let caught=false;try{explore(f)}catch(e){if(e.message.startsWith("missing coverage"))throw e;caught=true;mutants[f]=e.message.split(" {")[0];}if(!caught)throw Error("undetected "+f);
 }
 return {...r,mutants,evidence:"BOUNDED_CONDITIONAL_SERVICE_OPPORTUNITIES_ONLY"};
}
console.log(JSON.stringify(run(),null,2));
