// Abstract sequential state machine, not actual scheduler or compiler proof.
function verifyCut(){
  const initial={phase:"run",owner:true,parent:false,child:false};
  const actions=["issue-parent","issue-child","release-parent","release-child","suspend","resume","cancel","cleanup-child","cleanup-parent","cleanup-owner","finish"];
  function invariant(s){
    return (!s.child||s.parent)&&(!s.parent||s.owner)&&
      (s.phase!=="suspended"||s.owner&&!s.parent&&!s.child)&&
      (s.phase!=="retired"||!s.owner&&!s.parent&&!s.child)&&
      (s.phase!=="run"||s.owner);
  }
  function next(s,a,mut=""){
    let n={...s};
    if(a==="issue-parent"&&s.phase==="run"&&s.owner&&!s.parent)n.parent=true;
    else if(a==="issue-child"&&s.phase==="run"&&s.parent&&!s.child)n.child=true;
    else if(a==="release-child"&&s.phase==="run"&&s.child)n.child=false;
    else if(a==="release-parent"&&s.phase==="run"&&s.parent&&(!s.child||mut==="parent-first"))n.parent=false;
    else if(a==="suspend"&&s.phase==="run"&&s.owner&&(!s.parent&&!s.child||mut==="suspend-live-loan"))n.phase="suspended";
    else if(a==="resume"&&(s.phase==="suspended"||mut==="resume-retiring"&&s.phase==="retiring"))n.phase="run";
    else if(a==="cancel"&&(s.phase==="run"||s.phase==="suspended"))n.phase="retiring";
    else if(a==="cleanup-child"&&s.phase==="retiring"&&s.child)n.child=false;
    else if(a==="cleanup-parent"&&s.phase==="retiring"&&s.parent&&(!s.child||mut==="parent-first"))n.parent=false;
    else if(a==="cleanup-owner"&&s.phase==="retiring"&&s.owner&&(!s.parent&&!s.child||mut==="owner-first"))n.owner=false;
    else if(a==="finish"&&s.phase==="retiring"&&(!s.owner&&!s.parent&&!s.child||mut==="finish-early"))n.phase="retired";
    else return null;
    return n;
  }
  function oracle(s,a){
    if(s.phase==="retired")return false;
    if(s.phase==="suspended")return a==="resume"||a==="cancel";
    if(s.phase==="retiring"){
      if(s.child)return a==="cleanup-child";
      if(s.parent)return a==="cleanup-parent";
      if(s.owner)return a==="cleanup-owner";
      return a==="finish";
    }
    switch(a){
      case "issue-parent":return !s.parent;
      case "issue-child":return s.parent&&!s.child;
      case "release-child":return s.child;
      case "release-parent":return s.parent&&!s.child;
      case "suspend":return !s.parent&&!s.child;
      case "cancel":return true;
      default:return false;
    }
  }
  const q=[initial],seen=new Set([JSON.stringify(initial)]);
  let checks=0,admitted=0,retired=0;
  const killed=new Set(),mutants=["parent-first","suspend-live-loan","resume-retiring","owner-first","finish-early"];
  for(let i=0;i<q.length;i++){
    const s=q[i];if(!invariant(s))throw Error("bad reachable state");
    if(s.phase==="retired")retired++;
    for(const a of actions){
      checks++;const expected=oracle(s,a),n=next(s,a);
      if(Boolean(n)!==expected)throw Error("oracle mismatch");
      if(n){admitted++;if(!invariant(n))throw Error("bad transition");const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push(n);}}
      for(const m of mutants){const v=next(s,a,m);if(Boolean(v)!==expected||v&&!invariant(v))killed.add(m);}
    }
  }
  const rank=s=>Number(s.owner)+Number(s.parent)+Number(s.child)+Number(s.phase==="retiring");
  for(const s of q.filter(x=>x.phase==="retiring")){
    const successors=actions.map(a=>next(s,a)).filter(Boolean);
    if(successors.length!==1||rank(successors[0])>=rank(s))throw Error("retirement not decreasing");
  }
  if(killed.size!==mutants.length||retired!==1)throw Error("nonvacuity");
  return {reachable:q.length,checks,admitted,denied:checks-admitted,retired,mutantsDetected:[...killed].sort()};
}
console.log(JSON.stringify(verifyCut()));
