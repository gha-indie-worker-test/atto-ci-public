// Bounded reference model of movable execution-loan ownership, not native refinement.
function run(mutant="none"){
 const initial={h:[0,0,0],phase:[0,0,0,0],closed:[false,false]}, owner=x=>Math.floor((x-1)/2);
 const seen=new Set(),q=[{s:initial,t:[]}];let edges=0,closedWithLoans=0;
 const k=JSON.stringify;
 for(let i=0;i<q.length;i++){
  const {s,t}=q[i],sk=k(s);if(seen.has(sk))continue;seen.add(sk);
  if(s.phase.some((p,j)=>p===1&&s.closed[owner(j+1)]))closedWithLoans++;
  const events=[];
  for(let a=0;a<3;a++){events.push(["release",a,0]);for(let b=0;b<3;b++)events.push(["move",a,b]);for(let id=1;id<=4;id++)events.push(["issue",a,id]);}
  for(let a=0;a<2;a++)events.push(["close",a,0]);
  for(const [e,a,b] of events){
   const n={h:[...s.h],phase:[...s.phase],closed:[...s.closed]};
   const retire=id=>{if(id)n.phase[id-1]=2};
   if(e==="issue"&&!s.h[a]&&!s.closed[owner(b)]&&s.phase[b-1]===0){n.h[a]=b;n.phase[b-1]=1;}
   if(e==="release"&&s.h[a]){retire(s.h[a]);n.h[a]=0;}
   if(e==="move"&&a!==b){if(mutant!=="leak-destination")retire(s.h[b]);n.h[b]=s.h[a];if(mutant!=="duplicate-source")n.h[a]=0;}
   if(e==="close"){n.closed[a]=true;if(mutant==="early-reclaim")for(let id=1;id<=4;id++)if(owner(id)===a&&n.phase[id-1]===1)n.phase[id-1]=2;}
   edges++;
   const why=[1,2,3,4].some(id=>n.h.filter(x=>x===id).length!==Number(n.phase[id-1]===1))?"unique physical owner/accounting":n.phase.some((p,j)=>p<s.phase[j])?"nonmonotone loan":s.closed.some((c,j)=>c&&!n.closed[j])?"reopened":null;
   if(why)return {states:seen.size,edges,failure:why,trace:[...t,[e,a,b]]};
   if(!seen.has(k(n)))q.push({s:n,t:[...t,[e,a,b]]});
  }
 }
 return {states:seen.size,edges,closedWithLoans,failure:null};
}
const reference=run(),mutants=["leak-destination","duplicate-source","early-reclaim"].map(m=>({mutation:m,...run(m)}));
if(reference.failure||!reference.closedWithLoans||mutants.some(x=>!x.failure))throw Error("unexpected result");
console.log(JSON.stringify({subject:"bounded_reference_model",reference,mutants,backend_refinement:"NOT_PROVEN"}));
