// Bounded serialized management API model; not runtime or crash-durability evidence.
function verify(){
 const initial={epoch:1,artifact:0,ops:[null,null]};
 const key=JSON.stringify;
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const actions=[];
 for(let id=0;id<2;id++){for(let expected=1;expected<=3;expected++)for(let artifact=0;artifact<2;artifact++)actions.push({type:"stage",id,expected,artifact});for(const type of ["commit","abort","expire"])actions.push({type,id})}
 function step(s,a,mutant){
  const op=s.ops[a.id], n={...s,ops:s.ops.slice()};
  if(a.type==="stage"){
   if(op){if(mutant==="reuse_id"&&op.phase==="expired"){}else return {state:s,outcome:op.expected===a.expected&&op.artifact===a.artifact?(op.phase==="expired"?"expired":"existing"):"conflict"}}
   if(a.expected!==s.epoch||s.epoch===3||a.artifact===s.artifact)return {state:s,outcome:"stale_or_invalid"};
   n.ops[a.id]={expected:a.expected,artifact:a.artifact,phase:"staged"};return {state:n,outcome:"staged"};
  }
  if(!op)return {state:s,outcome:"unknown"};
  if(op.phase==="expired")return {state:s,outcome:"expired"};
  if(a.type==="expire"&&["committed","aborted"].includes(op.phase)){n.ops[a.id]={...op,phase:"expired"};return {state:n,outcome:"expired"}}
  if(a.type==="abort"&&op.phase==="staged"){n.ops[a.id]={...op,phase:"aborted"};return {state:n,outcome:"aborted"}}
  if(a.type==="commit"&&(op.phase==="staged"||mutant==="commit_aborted"&&op.phase==="aborted")&&(op.expected===s.epoch||mutant==="skip_cas")&&s.epoch<3){
   n.epoch=s.epoch+1;n.artifact=op.artifact;n.ops[a.id]={...op,phase:"committed",receipt:n.epoch};return {state:n,outcome:"committed"};
  }
  return {state:s,outcome:op.phase==="staged"?"stale_or_invalid":op.phase};
 }
 function valid(s,a,r){
  const n=r.state,o=s.ops[a.id],p=n.ops[a.id];
  if(n.epoch<s.epoch||n.epoch>3)return false;
  if(o&&(p.expected!==o.expected||p.artifact!==o.artifact))return false;
  if(o?.phase==="expired"&&key(s)!==key(n))return false;
  if(o?.phase==="aborted"&&p.phase==="committed")return false;
  if(n.epoch!==s.epoch)return a.type==="commit"&&o?.phase==="staged"&&o.expected===s.epoch&&n.epoch===s.epoch+1&&n.artifact===o.artifact&&p.receipt===n.epoch;
  return n.artifact===s.artifact;
 }
 function explore(m){
  const queue=[initial],seen=new Set([key(initial)]);let edges=0,commits=0,rollback=0,expired=0;
  for(let i=0;i<queue.length;i++)for(const a of actions){
   const s=queue[i],r=step(s,a,m);edges++;
   if(!valid(s,a,r))return {violation:a.type,states:seen.size,edges};
   if(r.state.epoch>s.epoch){commits++;if(r.state.artifact===0)rollback++}
   if(r.outcome==="expired")expired++;
   const k=key(r.state);if(!seen.has(k)){seen.add(k);queue.push(r.state)}
  }
  return {states:seen.size,edges,commits,rollback,expired,violation:null};
 }
 const correct=explore(null);assert(!correct.violation&&correct.commits&&correct.rollback&&correct.expired,"missing positive paths");
 const mutants={};for(const m of ["skip_cas","commit_aborted","reuse_id"]){mutants[m]=explore(m);assert(mutants[m].violation,"mutation escaped: "+m)}
 return {correct,mutants};
}
console.log(JSON.stringify(verify(), null, 2));
