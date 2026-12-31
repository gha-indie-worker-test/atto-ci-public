// Source-free bounded reference only; no production compiler or scheduler execution.
// Two actors, two mailboxes of two messages, two carriers, quantum two, three ready operations per turn.
// Atomic transitions, no timer/I/O/STOP, weak memory, or ongoing-admission liveness claim.
function runModel(){
  const A=2,W=2,Q=2,L=3,M=2;
  const initial={actors:Array.from({length:A},()=>({phase:"idle",done:0,turn:-1,remaining:0,spent:0,slice:0})),queues:[[],[]],workers:[-1,-1]};
  const clone=s=>JSON.parse(JSON.stringify(s));
  const check=(s)=>{
    for(let i=0;i<A;i++){
      const a=s.actors[i],q=s.queues.flat().filter(x=>x===i).length,w=s.workers.filter(x=>x===i).length;
      if(q!==Number(a.phase==="ready")||w!==Number(a.phase==="running")||q+w>1)throw Error("unique physical ownership");
      const active=a.phase==="ready"||a.phase==="running";
      if(active?(a.turn!==a.done||a.done>=M||a.remaining<1||a.remaining>L):(a.turn!==-1||a.remaining!==0))throw Error("logical turn ownership");
      if(a.done<0||a.done>M||(a.phase==="done")!==(a.done===M))throw Error("mailbox order");
      if(a.spent!==a.slice||a.spent<0||a.spent>=Q||(a.phase!=="running"&&a.spent!==0))throw Error("cooperative budget");
    }
  };
  const rank=s=>2*s.actors.reduce((v,a)=>v+a.remaining,0)-s.workers.filter(x=>x!==-1).length;
  const edges=s=>{
    const out=[];
    for(let i=0;i<A;i++)if(s.actors[i].phase==="idle"){
      const t=clone(s),a=t.actors[i];a.phase="ready";a.turn=a.done;a.remaining=L;t.queues[i%W].push(i);out.push({kind:"admit",t,i});
    }
    for(let w=0;w<W;w++){
      if(s.workers[w]===-1){
        const lane=s.queues[w].length?w:1-w;if(!s.queues[lane].length)continue;
        const t=clone(s),i=t.queues[lane].shift();t.workers[w]=i;t.actors[i].phase="running";out.push({kind:lane===w?"dispatch":"steal",t,i,w});
      }else{
        const t=clone(s),i=t.workers[w],a=t.actors[i];a.remaining--;a.spent++;a.slice++;
        let kind="ready-await";
        if(a.remaining===0){a.done++;a.turn=-1;a.phase=a.done===M?"done":"idle";a.spent=0;a.slice=0;t.workers[w]=-1;kind="finish";}
        else if(a.spent===Q){a.phase="ready";a.spent=0;a.slice=0;t.workers[w]=-1;t.queues[w].push(i);kind="budget-yield";}
        out.push({kind,t,i,w});
      }
    }return out;
  };
  const seen=new Set([JSON.stringify(initial)]),todo=[initial],counts={},mutants=new Set();let transitions=0,rankChecks=0,maxRank=0;
  const reject=(name,t)=>{if(mutants.has(name))return;let rejected=false;try{check(t)}catch{rejected=true}if(!rejected)throw Error("mutation accepted: "+name);mutants.add(name);};
  while(todo.length){
    const s=todo.pop();check(s);maxRank=Math.max(maxRank,rank(s));const next=edges(s);
    if(rank(s)>0&&!next.some(e=>e.kind!=="admit"))throw Error("stranded admitted work");
    for(const {kind,t,i,w} of next){
      transitions++;counts[kind]=(counts[kind]||0)+1;check(t);
      if(kind!=="admit"){rankChecks++;if(rank(t)>=rank(s))throw Error("nondecreasing rank");}
      if(kind==="budget-yield"){
        if(t.actors[i].turn!==s.actors[i].turn)throw Error("turn lost across yield");
        const u=clone(t);u.actors[i].turn=-1;reject("release logical turn on budget yield",u);
        const v=clone(t);v.queues[w].push(i);reject("duplicate ready publication",v);
        const z=clone(t);z.queues[w]=z.queues[w].filter(x=>x!==i);reject("lost ready publication",z);
      }
      if(kind==="ready-await"){const u=clone(t);u.actors[i].spent=0;reject("always-ready await resets budget",u);}
      if(kind==="steal"){const u=clone(t);u.queues[1-w].push(i);reject("steal without removing source",u);}
      const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
    }
  }
  if(mutants.size!==5)throw Error("missing mutation coverage");
  return {states:seen.size,transitions,rankChecks,maxRank,counts,mutants:[...mutants].sort()};
}
const result=runModel();
const expected={"states":353,"transitions":700,"rankChecks":616,"maxRank":12,"counts":{"admit":84,"steal":108,"dispatch":172,"ready-await":112,"budget-yield":112,"finish":112},"mutants":["always-ready await resets budget","duplicate ready publication","lost ready publication","release logical turn on budget yield","steal without removing source"]};
if(JSON.stringify(result)!==JSON.stringify(expected))throw Error('model receipt changed');
console.log(JSON.stringify(result));
