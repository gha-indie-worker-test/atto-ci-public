// Proposed portable bounded FAIR cursor reference, not runtime refinement.
// Two arms, two generations, capped commit count, serialized coordinator events.
// Cursor rotates after a committed FAIR nondefault winner, including terminal
// readiness failure. Miss/default/cancel/PRIORITY do not spend FAIR credit.
// The model abstracts registration lifetime, ownership and real races.
// Java implementation candidate: atto-lang/atto-source.java#2446, 8a94e01e090c9759c2d8ba947c0406fdc9e8f0af.
// All compiler backends: NOT_EXECUTED. Run with Node.
function verify(){
 const actions=["miss","default","cancel","priority0","priority1","fair0","fair1","fairBoth","closed0","closed1","restart"];
 const initial={generation:0,cursor:0,commits:0};
 const bound=3;
 function step(s,a,mut){const n={...s};let winner=-1;let rotate=false;
 if(a==="restart"){if(s.generation===1)return null;n.generation++;n.cursor=0;return {n,winner};}
 if(a.startsWith("fair")||a.startsWith("closed")){winner=a==="fairBoth"?s.cursor:Number(a.at(-1));rotate=true;}
 if(a.startsWith("priority"))winner=Number(a.at(-1));
 if(rotate){n.cursor=(winner+1)%2;n.commits=Math.min(bound,s.commits+1);}
 if(mut==="attempt"&&!rotate)n.cursor=(s.cursor+1)%2;
 if(mut==="default"&&a==="default")n.cursor=(s.cursor+1)%2;
 if(mut==="ignore-failure"&&a.startsWith("closed"))n.cursor=s.cursor;
 if(mut==="priority"&&a.startsWith("priority"))n.cursor=(winner+1)%2;
 return {n,winner};
 }
 function bad(s,a,r){if(a==="restart")return r.n.cursor!==0?"new generation inherits credit":null;
 const isCommit=a.startsWith("fair")||a.startsWith("closed");const expected=isCommit?(r.winner+1)%2:s.cursor;
 return r.n.cursor!==expected?"cursor changed outside correct FAIR commit":null;}
 function explore(mut){let edges=0;const q=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);for(let i=0;i<q.length;i++){const {s,t}=q[i];for(const a of actions){const r=step(s,a,mut);if(!r)continue;edges++;const error=bad(s,a,r);if(error)return {states:seen.size,edges,error,witness:[...t,a]};const key=JSON.stringify(r.n);if(!seen.has(key)){seen.add(key);q.push({s:r.n,t:[...t,a]});}}}return {states:seen.size,edges,error:null};}
 const reference=explore("none");if(reference.error)throw Error(reference.error);const mutants={};for(const m of ["attempt","default","ignore-failure","priority"]){const r=explore(m);if(!r.error)throw Error("undetected "+m);mutants[m]=r;}
 const traces=[
 {events:["miss","default","cancel","fairBoth","fairBoth"],expected:[0,0,0,1,0]},
 {events:["fair0","priority0","fairBoth"],expected:[1,1,0]},
 {events:["closed0","fairBoth","closed1"],expected:[1,0,0]},
 {events:["fair0","restart","fairBoth"],expected:[1,0,1]}
 ];for(const trace of traces){let s=initial;const seen=[];for(const a of trace.events){s=step(s,a,"none").n;seen.push(s.cursor);}if(JSON.stringify(seen)!==JSON.stringify(trace.expected))throw Error("trace mismatch");}
 return {reference,mutants,traces};
}
console.log(JSON.stringify(verify(),null,2));
