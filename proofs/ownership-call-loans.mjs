// Bounded abstract synchronous call-loan authority and exceptional cleanup; not compiler certification.
export function verifyCallLoans(){
 const initial={live:[true,true],frames:[]};
 const actions=[{op:"push"},{op:"enter"},{op:"return"},{op:"throw"}];
 for(let owner=0;owner<2;owner++)for(const op of ["read","write","move","mutate","observe"])actions.push({op,owner});
 const key=s=>JSON.stringify(s);
 const loans=(s,owner)=>s.frames.flatMap(f=>f.loans).filter(x=>x.owner===owner);
 function step(s,a,m){
  const n={live:[...s.live],frames:s.frames.map(f=>({phase:f.phase,loans:f.loans.map(x=>({...x}))}))};
  const f=n.frames.at(-1),o=a.owner;
  const current=o===undefined?[]:loans(s,o);
  if(a.op==="push"){
   if(s.frames.length===2)return null;
   n.frames.push({phase:"args",loans:[]});
  }else if(a.op==="enter"){
   if(!f||f.phase!=="args")return null;
   f.phase="body";
  }else if(a.op==="return"||a.op==="throw"){
   if(!f||(a.op==="return"&&f.phase!=="body"))return null;
   n.frames.pop();
   if(m==="release_outer"&&n.frames.length)n.frames[0].loans=[];
  }else if(a.op==="read"||a.op==="write"){
   if(!f||f.phase!=="args"||f.loans.length===2||!s.live[o])return null;
   if(a.op==="write"&&o===1&&m!=="immutable_write")return null;
   if((current.some(l=>l.kind==="write")||(a.op==="write"&&current.length))&&m!=="overlap")return null;
   f.loans.push({owner:o,kind:a.op});
  }else if(a.op==="move"||a.op==="mutate"||a.op==="observe"){
   if(!s.live[o])return null;
   if(a.op==="move"){
    if(current.length&&m!=="move_live_loan")return null;
    n.live[o]=false;
   }else if(a.op==="mutate"){
    if(o===1||current.length)return null;
   }else if(current.some(l=>l.kind==="write"))return null;
  }else throw Error("unknown");
  return n;
 }
 function check(s,a,n){
  for(let o=0;o<2;o++){
   const ls=loans(n,o),writes=ls.filter(l=>l.kind==="write").length;
   if(writes&&(writes!==1||ls.length!==1))return "exclusive loan overlaps another loan";
   if(o===1&&writes)return "immutable root grants exclusive authority";
   if(!n.live[o]&&ls.length)return "moved root retains a loan";
  }
  if((a.op==="return"||a.op==="throw")&&key(n.frames)!==key(s.frames.slice(0,-1)))return "nested frame retires parent loans";
  return null;
 }
 function explore(m){
  const q=[{s:initial,parent:-1,a:null}],seen=new Set([key(initial)]),coverage=new Set();let edges=0,rejected=0;
  for(let k=0;k<q.length;k++)for(const a of actions){
   const s=q[k].s,n=step(s,a,m);
   if(!n){rejected++;continue}edges++;
   const error=check(s,a,n);
   if(error){const trace=[a];for(let j=k;q[j].parent>=0;j=q[j].parent)trace.unshift(q[j].a);return {error,trace}}
   if(a.op==="read"&&loans(s,a.owner).length)coverage.add("overlapping-readers");
   if(a.op==="write")coverage.add("exclusive-call-loan");
   if(a.op==="read"&&s.frames.length===2&&s.frames[0].loans.length)coverage.add("nested-argument-loan");
   if(a.op==="throw"&&s.frames.at(-1).phase==="args"&&s.frames.at(-1).loans.length)coverage.add("argument-failure-unwind");
   if(a.op==="throw"&&s.frames.at(-1).phase==="body"&&s.frames.at(-1).loans.length)coverage.add("body-failure-unwind");
   if(a.op==="return"&&s.frames.length===2&&s.frames[0].loans.length)coverage.add("nested-return-preserves-parent");
   if(a.op==="move"&&s.frames.length===0)coverage.add("move-after-no-live-loan");
   if(!seen.has(key(n))){seen.add(key(n));q.push({s:n,parent:k,a})}
  }return {states:q.length,edges,rejected,coverage:[...coverage].sort()}
 }
 const baseline=explore("");
 if(baseline.error||baseline.coverage.length!==7)throw Error(JSON.stringify(baseline));
 const mutants={};for(const m of ["overlap","immutable_write","release_outer","move_live_loan"]){const x=explore(m);if(!x.error)throw Error("undetected "+m);mutants[m]=x}
 return {baseline,mutants,scope:"two distinct named roots, one immutable, two nested synchronous frames and two loan arguments per frame; no reborrows, suspension, alias projections, compiler refinement or liveness proof"};
}
