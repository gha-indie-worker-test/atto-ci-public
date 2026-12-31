// Run with Node.js: node formal/typed-local-loan-cleanup-bounded-v1.js
// Exhausts all reachable states for the stated finite domain, with an independent transition oracle.
function verifyTypedLoanCleanup() {
  // MODEL_ONLY: finite state reachability, not compiler or guest qualification.
  // Three receipt slots, two-reader counter ceiling, two issuance generations,
  // two lexical scopes. Generations never wrap; exhaustion denies acquisition.
  const slots=3, limit=2, maxGeneration=2;
  const fresh=()=>({live:true,count:0,receipts:Array.from({length:slots},()=>({generation:0,scope:-1}))});
  const actions=[];
  for(let i=0;i<slots;i++){
    for(let scope=0;scope<2;scope++) actions.push({kind:"acquire",i,scope});
    for(let generation=0;generation<=maxGeneration;generation++) actions.push({kind:"release",i,generation});
  }
  for(const kind of ["continue","break","return","exception","cancel"])
    for(let scope=0;scope<2;scope++) actions.push({kind,scope});
  actions.push({kind:"move"});
  const exits=new Set(["continue","break","return","exception","cancel"]);
  const key=s=>JSON.stringify(s);
  function step(s,a,mutant) {
    const t=JSON.parse(key(s));
    const r=t.receipts[a.i];
    if(a.kind==="acquire"){
      if(!t.live||r.scope!==-1||r.generation>=maxGeneration||(t.count>=limit&&mutant!=="overflow")) return null;
      r.generation++;r.scope=a.scope;t.count++;
    }else if(a.kind==="release"){
      if((r.scope===-1&&mutant!=="double-release")||(r.generation!==a.generation&&mutant!=="stale-release"))return null;
      r.scope=-1;t.count--;
    }else if(exits.has(a.kind)){
      if(mutant==="cancel-leak"&&a.kind==="cancel")return t;
      for(const entry of t.receipts)if(entry.scope===a.scope){entry.scope=-1;t.count--;}
    }else if(a.kind==="move"){
      if(!t.live||(t.count!==0&&mutant!=="move-live"))return null;
      t.live=false;
    }else throw Error("unknown action");
    return t;
  }
  function oracle(s,a,t) {
    const active=s.receipts.filter(r=>r.scope!==-1).length;
    const old=s.receipts[a.i];
    let admitted;
    switch(a.kind){
      case "acquire":admitted=s.live&&active<limit&&old.scope===-1&&old.generation<maxGeneration;break;
      case "release":admitted=old.scope!==-1&&old.generation===a.generation;break;
      case "move":admitted=s.live&&active===0;break;
      default:admitted=exits.has(a.kind);
    }
    if(admitted!==(t!==null))return "admission mismatch";
    if(t===null)return null;
    const expected=s.receipts.map((r,i)=>{
      if(a.kind==="acquire"&&i===a.i)return {generation:r.generation+1,scope:a.scope};
      if((a.kind==="release"&&i===a.i)||(exits.has(a.kind)&&r.scope===a.scope))return {generation:r.generation,scope:-1};
      return r;
    });
    const actualCount=t.receipts.filter(r=>r.scope!==-1).length;
    if(t.count!==actualCount||actualCount>limit||(!t.live&&actualCount!==0))return "reader invariant";
    if(t.receipts.some(r=>r.generation<0||r.generation>maxGeneration||![-1,0,1].includes(r.scope)))return "receipt range";
    if(key(t.receipts)!==key(expected)||t.live!==(a.kind==="move"?false:s.live))return "transition postcondition";
    return null;
  }
  const initial=fresh(), queue=[initial], visited=new Set([key(initial)]);
  let transitions=0, accepted=0, denied=0;
  const mutants=["overflow","double-release","stale-release","cancel-leak","move-live"];
  const witnesses={};
  for(let cursor=0;cursor<queue.length;cursor++){
    const s=queue[cursor];
    for(const a of actions){
      transitions++;
      const t=step(s,a,"");
      const violation=oracle(s,a,t);
      if(violation)throw Error(JSON.stringify({s,a,t,violation}));
      if(t===null)denied++;
      else {accepted++;const k=key(t);if(!visited.has(k)){visited.add(k);queue.push(t);}}
      for(const mutant of mutants){
        if(witnesses[mutant])continue;
        const violation=oracle(s,a,step(s,a,mutant));
        if(violation)witnesses[mutant]={state:s,action:a,violation};
      }
    }
  }
  if(Object.keys(witnesses).length!==mutants.length||accepted===0||denied===0)throw Error("vacuous model");
  return {classification:"MODEL_ONLY",states:queue.length,actions:actions.length,transitions,accepted,denied,violations:0,mutants:witnesses};
}
console.log(JSON.stringify(verifyTypedLoanCleanup(), null, 2));
