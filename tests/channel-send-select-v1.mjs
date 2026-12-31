// Bounded reference model: conservative deferred preparation profile only.
function selectModel(){
 const initial={phase:"open",winner:-1,arms:[0,1].map(()=>({state:"source",prepared:0,moves:0,commits:0,releases:0}))};
 const modes=["take","copy"];
 const events=["reserve","select","prepare","commit","cancel","close","lose","retry"];
 function step(s,i,event,fault=""){
  const n={...s,arms:s.arms.map(a=>({...a}))},a=n.arms[i];
  if(event==="reserve"&&n.phase==="open"&&a.state==="source"){a.state="reserved";if(fault==="speculative-move"&&modes[i]==="take")a.moves++}
  else if(event==="select"&&n.phase==="open"&&a.state==="reserved"){n.phase="selected";n.winner=i}
  else if(event==="prepare"&&n.phase==="selected"&&n.winner===i&&a.state==="reserved"){a.state="prepared";a.prepared++;if(modes[i]==="take")a.moves++}
  else if(event==="commit"&&((n.phase==="selected"&&n.winner===i&&a.state==="prepared")||(fault==="early-commit"&&n.phase==="selected"&&n.winner===i&&a.state==="reserved")||(fault==="loser-commit"&&n.phase==="selected"&&a.state==="reserved"&&n.winner!==i))){a.state="committed";a.commits++;n.phase="committed"}
  else if((event==="cancel"||event==="close")&&["open","selected"].includes(n.phase)){n.phase="cancelled";for(const b of n.arms)if(b.state==="reserved"||b.state==="prepared"){b.state=b.state==="prepared"?"disposed":"released";b.releases++}}
  else if(event==="lose"&&n.winner!==i&&n.winner!==-1&&a.state==="reserved"){a.state="released";a.releases++}
  else if(event==="retry"&&fault==="repeat-prepare"&&a.state==="prepared"){a.prepared++}
  return n;
 }
 function invariant(s){
  if(s.arms.reduce((a,b)=>a+b.commits,0)>1)return false;
  return s.arms.every((a,i)=>{
   if(a.prepared>1||a.moves>1||a.commits>1||a.releases>1)return false;
   if(a.moves!==(modes[i]==="take"?a.prepared:0))return false;
   if(a.prepared&&s.winner!==i)return false;
   if(a.commits&&(s.winner!==i||a.prepared!==1||a.state!=="committed"))return false;
   if(a.state==="released"&&a.prepared)return false;
   if(a.state==="disposed"&&(!a.prepared||a.commits))return false;
   if(s.phase==="cancelled"&&["reserved","prepared","committed"].includes(a.state))return false;
   return true;
  });
 }
 function explore(fault=""){
  const q=[initial],seen=new Set([JSON.stringify(initial)]);let edges=0;
  for(let j=0;j<q.length;j++)for(let i=0;i<2;i++)for(const e of events){const n=step(q[j],i,e,fault);edges++;if(!invariant(n))return {violation:true,event:e,arm:i,edges};const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push(n)}}
  return {violation:false,states:q.length,edges};
 }
 const normal=explore();if(normal.violation)throw Error("safe model violates invariant");
 const negative=["speculative-move","early-commit","loser-commit","repeat-prepare"].map(f=>({fault:f,...explore(f)}));if(negative.some(n=>!n.violation))throw Error("undetected injected fault");
 // Explicitly check the winner and losing arm settle independently.
 let s=initial;for(const [i,e] of [[0,"reserve"],[1,"reserve"],[1,"select"],[1,"prepare"],[1,"commit"],[0,"lose"]])s=step(s,i,e);
 if(s.arms[0].moves!==0||s.arms[0].state!=="released"||s.arms[1].commits!==1)throw Error("losing take consumed");
 return {normal,negative,scope:"two distinct source owners, one take arm and one copy arm, deferred preparation only; bounded abstract safety, not liveness"};
}
console.log(JSON.stringify(selectModel(),null,2));
