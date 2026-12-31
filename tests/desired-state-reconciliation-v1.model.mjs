// Bounded host reference only; no Atto guest execution or runtime refinement claim.
// Run: node tests/desired-state-reconciliation-v1.model.mjs
function verify(mutant="none") {
  const initial=[0,0,0,0,0,null]; // desired, actual count, spec rev, observed rev, epoch, pending plan
  const key=s=>JSON.stringify(s), seen=new Map([[key(initial),initial]]), queue=[initial];
  let transitions=0, commits=0, stale=0, fixed=0, replay=0, maxRank=0;
  function valid(s,p) {return (mutant==="spec"||p[0]===s[2])&&(mutant==="observation"||p[1]===s[3])&&(mutant==="epoch"||p[2]===s[4]);}
  function edges(s) {
    const [d,a,r,v,e,p]=s, out=[];
    if(r<2) for(let n=0;n<=2;n++) if(n!==d) out.push(["desired",[n,a,r+1,v,e,p]]);
    if(v<5&&a>0) out.push(["failure",[d,a-1,r,v+1,e,p]]);
    if(e<2) out.push(["handoff",[d,a,r,v,e+1,p]]);
    if(p) out.push(["discard",[d,a,r,v,e,null]]);
    if(a!==d) out.push(["plan",[d,a,r,v,e,[r,v,e,Math.sign(d-a)]]]);
    if(p&&v<5) {
      if(valid(s,p)) out.push(["commit",[d,a+(mutant==="direction"?-p[3]:p[3]),r,v+(mutant==="replay"?0:1),e,p]]);
      else out.push(["reject",[d,a,r,v,e,null]]);
    }
    return out;
  }
  for(let i=0;i<queue.length;i++){
    const s=queue[i], [d,a,r,v,e,p]=s;
    if(a<0||a>2) throw Error("resource bound");
    if(a===d) fixed++;
    maxRank=Math.max(maxRank,Math.abs(d-a));
    for(const [action,t] of edges(s)){
      transitions++;
      if(action==="commit"){
        commits++;
        if(!p||p[0]!==r||p[1]!==v||p[2]!==e) throw Error("stale authorization: "+key(s));
        if(t[3]!==v+1) throw Error("revision did not advance");
        if(Math.abs(d-t[1])!==Math.abs(d-a)-1) throw Error("rank did not decrease");
        if(t[1]<0||t[1]>2) throw Error("quota");
        if(t[5]&&t[5][1]!==t[3]) replay++;
        else throw Error("replay not fenced");
      }
      if(action==="reject"){
        stale++;
        if(t.slice(0,5).some((x,j)=>x!==s[j])) throw Error("rejected plan mutated resources");
      }
      if(!seen.has(key(t))){seen.set(key(t),t);queue.push(t);}
    }
    // Conditional constructive convergence: no environmental changes, enough remaining revisions,
    // fresh plan then atomic successful commit. This is not a scheduler fairness claim.
    if(v+Math.abs(d-a)<=5){
      let cur=s;
      for(let j=0;j<Math.abs(d-a);j++){
        const planned=edges(cur).find(x=>x[0]==="plan")[1];
        const applied=edges(planned).find(x=>x[0]==="commit");
        if(!applied) throw Error("no constructive progress");
        cur=applied[1];
      }
      if(cur[0]!==cur[1]) throw Error("failed convergence");
    }
  }
  if(!commits||!stale||!fixed||!replay||maxRank!==2) throw Error("vacuous model");
  return {states:seen.size,transitions,commits,stale,fixed,replay,maxRank};
}
const result=verify();
for(const mutant of ["spec","observation","epoch","direction","replay"]){let caught=false;try{verify(mutant)}catch(e){caught=true;console.log(mutant+": "+e.message)}if(!caught)throw Error("surviving mutant: "+mutant);}
console.log(JSON.stringify(result));
