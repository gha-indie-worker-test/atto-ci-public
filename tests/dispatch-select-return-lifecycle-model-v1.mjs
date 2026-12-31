// Bounded abstract select lifecycle. Not a proof of production scheduler or compiler.
function verify() {
  // Small abstract select lifecycle, 2 contenders, cancel, resume and duplicate events.
  // One selected delivery or cancellation; commit cannot be undone.
  const events=["ready0","ready1","cancel","resume","staleResume","retire"];
  function step(s,e,mutant){
    let t={...s};
    if(e.startsWith("ready")){
      if(t.phase==="waiting" || (mutant==="double-commit"&&t.phase==="committed")){
        t.phase="committed";t.winner=Number(e.slice(-1));t.commits++;t.reg=0;
      }
    }else if(e==="cancel"){
      if(t.phase==="waiting"){t.phase="cancelled";t.reg=0;t.retired++;}
      else if(t.phase==="committed"&&mutant==="undo-commit"){t.phase="cancelled";t.winner=-1;t.retired++;}
    }else if(e==="resume" || (e==="staleResume"&&mutant==="stale-resume")){
      if(t.phase==="committed"){t.phase="returned";t.returns++;t.cleanup++;}
      else if(t.phase==="returned"&&mutant==="double-cleanup"){t.cleanup++;}
    }else if(e==="retire"&&t.phase==="returned"){t.phase="retired";t.retired++;}
    return t;
  }
  function invariant(s,prev,e){
    if(s.commits>1||s.returns>1||s.cleanup!==s.returns||s.retired>1)return false;
    if(s.phase!=="waiting"&&s.reg!==0)return false;
    if(s.phase==="cancelled"&&(s.commits!==0||s.returns!==0))return false;
    if(s.commits===1&&s.winner<0)return false;
    if(prev.commits===1&&s.winner!==prev.winner)return false;
    if(e==="staleResume"&&JSON.stringify(s)!==JSON.stringify(prev))return false;
    return true;
  }
  const init={phase:"waiting",winner:-1,commits:0,returns:0,cleanup:0,retired:0,reg:2};
  let counts={};for(const mutant of ["none","double-commit","undo-commit","stale-resume","double-cleanup"]){
    let transitions=0,violations=0;const seen=new Set();
    function walk(s,depth){
      seen.add(JSON.stringify(s));
      if(!depth)return;
      for(const e of events){const t=step(s,e,mutant);transitions++;if(!invariant(t,s,e)){violations++;continue;}walk(t,depth-1);}
    }
    walk(init,7);counts[mutant]={transitions,violations,states:seen.size};
  }
  if(counts.none.violations!==0||Object.entries(counts).some(([m,c])=>m!=="none"&&!c.violations))throw Error("model invariant or mutation failure");
  return counts;
}
console.log(JSON.stringify(verify()));
