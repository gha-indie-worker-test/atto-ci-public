// Finite SC model: two reader indices, three publications, split writer scan.
// One claimant per index, payload generation abstraction, no memory-order or liveness claim.
function check(){
 const init={g:0,d:[0,0],r:[null,null],w:-1};
 const key=JSON.stringify;const set=(a,i,v)=>a.map((x,j)=>i===j?v:x);
 function bad(s){if(s.d[s.g%2]!==s.g)return "active payload incorrect";for(const r of s.r)if(r&&r[0]==="held"&&s.d[r[1]%2]!==r[1])return "held payload overwritten";return null;}
 function* step(s,f){
   const inactive=1-s.g%2;
   for(let i=0;i<2;i++){
    const r=s.r[i], change=v=>({...s,r:set(s.r,i,v)});
    if(!r)yield [`load ${i}`,change(["loaded",s.g])];
    else if(r[0]==="loaded")yield [`claim ${i}`,change(["claimed",r[1]])];
    else if(r[0]==="claimed")yield [`validate ${i}`,change(r[1]===s.g||f==="no_validate"?["held",r[1]]:null)];
    else yield [`release ${i}`,change(null)];
   }
   if(s.w===-1&&s.g<3)yield ["writer begin",{...s,w:0}];
   if(s.w>=0&&s.w<2){
    const r=s.r[s.w];const blocked=r&&r[0]!=="loaded"&&r[1]%2===inactive;
    if(!blocked||(f==="skip_slot"&&s.w===1))yield [`scan ${s.w}`,{...s,w:s.w+1}];
    else yield ["busy",{...s,w:-1}];
   }
   if(s.w===2)yield ["write inactive",{...s,d:set(s.d,inactive,s.g+1),w:3}];
   if(s.w===3)yield ["publish",{...s,g:s.g+1,w:-1}];
 }
 function explore(f){const q=[init],parents=[null],seen=new Set([key(init)]);let edges=0;
  for(let i=0;i<q.length;i++){const s=q[i],v=bad(s);if(v){let t=[],j=i;while(parents[j]){let [p,l]=parents[j];t.push(l);j=p;}return {states:q.length,edges,violation:v,trace:t.reverse()};}
   for(const [l,n] of step(s,f)){edges++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);parents.push([i,l]);}}
  }return {states:q.length,edges,violation:null};
 }
 const results=[null,"no_validate","skip_slot"].map(f=>({fault:f??"baseline",...explore(f)}));if(results.some((r,i)=>Boolean(r.violation)!==Boolean(i)))throw Error(JSON.stringify(results));return results;
}
for(const r of check())console.log(JSON.stringify(r));
