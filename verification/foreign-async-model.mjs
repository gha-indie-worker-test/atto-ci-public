// Foreign continuation finite-state reference for JVM and .NET.
// Run: node foreign-async-model.mjs
// Atomic transitions; one continuation and one actor incarnation, stale events abstract other incarnations.
// Completion/cancellation first terminal wins; teardown drops pending delivery and disposes once.
// No fairness, memory ordering, actual compiler or runtime refinement proof is claimed.
function model(){
  // Finite reference protocol, not a runtime implementation. Atomic event transitions.
  const events=["register","success","failure","cancel","deliver","teardown","staleSuccess","staleDeliver"];
  const initial={alive:true,registered:false,terminal:"none",queued:false,resumes:0,disposed:0};
  function next(s,e,mutant){
    const n={...s};
    if(e==="teardown"){if(s.alive){n.alive=false;n.disposed++;if(mutant!=="teardown-queue")n.queued=false;}return n;}
    if(e==="staleSuccess"){if(mutant!=="stale-callback")return n;e="success";}
    if(e==="staleDeliver")return n;
    if(e==="deliver"){
      if(s.queued&&(s.alive||mutant==="teardown-queue")){n.resumes=Math.min(2,s.resumes+1);if(mutant!=="duplicate-delivery")n.queued=false;}
      return n;
    }
    if(!s.alive)return n;
    if(e==="register"){n.registered=true;if(mutant==="lost-early-completion")return n;}
    else if(s.terminal==="none"||mutant==="terminal-overwrite")n.terminal=e;
    if(n.registered&&n.terminal!=="none"&&n.resumes===0)n.queued=true;
    return n;
  }
  function violation(s,e,n){
    if(n.resumes>1)return "multiple resume";
    if(!n.alive&&n.queued)return "queued after teardown";
    if(!s.alive&&n.resumes!==s.resumes)return "resume after teardown";
    if(n.disposed!==Number(!n.alive))return "cleanup count";
    if(e.startsWith("stale")&&JSON.stringify(s)!==JSON.stringify(n))return "stale event mutated state";
    if(s.terminal!=="none"&&n.terminal!==s.terminal)return "terminal overwrite";
    if(n.queued&&(!n.registered||n.terminal==="none"||n.resumes!==0))return "invalid ready queue";
    if(n.alive&&n.registered&&n.terminal!=="none"&&n.resumes===0&&!n.queued)return "lost ready continuation";
    if(n.resumes>s.resumes&&e!=="deliver")return "inline resume";
    return null;
  }
  function explore(mutant){
    const seen=new Set([JSON.stringify(initial)]), todo=[[initial,[]]];
    let edges=0;
    for(let i=0;i<todo.length;i++){
      const [s,trace]=todo[i];
      for(const e of events){
        const n=next(s,e,mutant), problem=violation(s,e,n);edges++;
        if(problem)return {problem,trace:[...trace,e],states:seen.size,edges};
        const key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);todo.push([n,[...trace,e]]);}
      }
    }
    return {states:seen.size,edges};
  }
  const baseline=explore("");
  if(baseline.problem)throw Error(JSON.stringify(baseline));
  const mutants=["teardown-queue","stale-callback","duplicate-delivery","lost-early-completion","terminal-overwrite"].map(name=>({name,...explore(name)}));
  if(mutants.some(x=>!x.problem))throw Error("surviving mutant");
  return {baseline,mutants};
}
console.log(JSON.stringify(model(), null, 2));
