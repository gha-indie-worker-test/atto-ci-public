// Bounded abstract model only; not a compiler/runtime refinement proof.
function checkModel(){
 const assert=(p,m)=>{if(!p)throw Error(m)};
 const initial={phase:"source",gen:0,consumed:0,delivered:0,disposed:0};
 const ops=["take","commit","reject","cancel","close","receive","retire","restart","stale"];
 function step(s,op,fault=""){
  let n={...s};
  if(op==="take"&&s.phase==="source"){n.phase="pending";n.consumed++}
  if(op==="commit"&&s.phase==="pending"){n.phase="queue"}
  if(["reject","cancel","close"].includes(op)&&s.phase==="pending"){n.phase="returned"}
  if(op==="receive"&&s.phase==="queue"){n.phase="receiver";n.delivered++}
  if(op==="retire"&&["source","pending","returned","receiver","queue"].includes(s.phase)){n.phase="disposed";n.disposed++}
  if(op==="restart"&&s.gen===0){n.gen=1;if(s.phase==="pending"){n.phase="disposed";n.disposed++}}
  if(fault==="duplicate"&&op==="receive"&&s.phase==="receiver")n.delivered++;
  if(fault==="resurrect"&&op==="reject"&&s.phase==="pending")n.phase="source";
  if(fault==="stale"&&op==="stale"&&s.gen===1&&s.phase==="disposed"){n.phase="receiver";n.delivered++}
  return n;
 }
 function invariant(s){return s.consumed<=1&&s.delivered<=1&&s.disposed<=1&&!(s.phase==="source"&&s.consumed!==0)&&!(s.phase==="receiver"&&s.disposed!==0)&&!(s.delivered>0&&["pending","queue","returned"].includes(s.phase))}
 function walk(fault=""){let q=[initial],seen=new Set([JSON.stringify(initial)]),edges=0;for(let i=0;i<q.length;i++){const s=q[i];for(const op of ops){const n=step(s,op,fault);edges++;if(!invariant(n))return {violation:true,op,state:n,edges};const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push(n)}}}return {violation:false,states:q.length,edges}}
 const safe=walk();assert(!safe.violation,"safe model");const negative=["duplicate","resurrect","stale"].map(f=>({fault:f,...walk(f)}));for(const n of negative)assert(n.violation,n.fault);
 // Independent explicit checks of rejected commit/cancel orderings and preservation.
 const p=step(initial,"take");assert(step(step(p,"cancel"),"commit").phase==="returned","cancel first");
 assert(step(step(p,"commit"),"cancel").phase==="queue","commit first");
 assert(step(step(p,"reject"),"take").consumed===1,"no automatic resurrection");
 return {safe,negative,orderedAssertions:3};
}
console.log(JSON.stringify(checkModel(),null,2));
