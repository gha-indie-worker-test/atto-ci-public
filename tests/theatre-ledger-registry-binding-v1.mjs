// HOST_ONLY serialized CAS abstraction. Registry lifetimes retained during pending bind; unique nonzero incarnation IDs assumed.
function verify(){
 function explore(max,mut="correct"){
  const initial={next:1,live:[],bound:0,ever:0,requests:[null,null],accepted:[]};
  const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0,denials=0,accepts=0,retirements=0;
  for(let i=0;i<q.length;i++){
   const {s,trace}=q[i];
   function push(t,label,bad=false){
    edges++;
    if(bad||(t.ever!==0&&t.bound!==t.ever)||t.accepted.some(x=>x!==t.ever))return {violation:true,trace:[...trace,label],before:s,after:t};
    const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,label]});}return null;
   }
   let bad;
   if(s.next<=max)if((bad=push({...s,next:s.next+1,live:[...s.live,s.next]},"create "+s.next)))return bad;
   for(const id of s.live){
    if(s.requests.some(r=>r?.id===id))continue;
    retirements++;
    const next={...s,live:s.live.filter(x=>x!==id)};
    if(mut==="reset-on-retire"&&id===s.bound)next.bound=0;
    if((bad=push(next,"retire "+id)))return bad;
   }
   for(let j=0;j<2;j++){
    const r=s.requests[j],replace=x=>s.requests.map((v,k)=>k===j?x:v);
    if(!r){for(const id of s.live){if((bad=push({...s,requests:replace({id,observed:s.bound})},`begin ${j}/${id}`)))return bad;}}
    else{
     const decision=mut==="check-then-store"?r.observed:s.bound;
     const admitted=decision===0||decision===r.id||mut==="numeric-runtime-only";
     if(admitted){
      accepts++;
      const t={...s,requests:replace(null),bound:decision===0?r.id:s.bound,ever:s.ever||r.id,accepted:[...new Set([...s.accepted,r.id])].sort()};
      if((bad=push(t,`accept ${j}/${r.id}`,s.bound!==0&&s.bound!==r.id)))return bad;
     }else{denials++;if((bad=push({...s,requests:replace(null)},`reject ${j}/${r.id}`)))return bad;}
    }
   }
  }
  return {violation:false,states:seen.size,edges,accepts,denials,retirements};
 }
 const configs=[1,2,3,4].map(n=>({max:n,...explore(n)}));
 if(configs.some(x=>x.violation))throw Error("invariant");
 const controls=["check-then-store","reset-on-retire","numeric-runtime-only"].map(m=>({mutation:m,...explore(3,m)}));
 if(controls.some(x=>!x.violation))throw Error("mutation escaped");
 const totals=Object.fromEntries(["states","edges","accepts","denials","retirements"].map(k=>[k,configs.reduce((a,x)=>a+x[k],0)]));
 return {configurations:configs.length,totals,controls};
}
console.log(JSON.stringify(verify(),null,2));
