// MODEL_ONLY: atomic bundles, finite DAG, quiescence assumed. Explicit pending cancellation and dependency-failure cancellation share a destination.
function qualifyBundleCancellation(){
 const holds=p=>p===1||p===2||p===3||p===6,terminal=p=>p===4||p===5,weights=[4,3,2,1,0,0,1];
 const statesCount={models:0,states:0,edges:0,terminal:0,maxSteps:0};
 const assert=(b,s)=>{if(!b)throw Error(s)};
 const encode=s=>s[0]+7*s[1]+49*s[2];
 const rank=s=>s.reduce((a,p)=>a+weights[p],0);
 // Two independent transition constructions: task-local event enumeration,
 // and destination-state filtering over the seven possible phases.
 function run(deps,cap,need){
   const usage=s=>cap.map((_,r)=>s.reduce((n,p,i)=>n+(holds(p)?need[i][r]:0),0));
   const ready=(s,i)=>deps[i].every(j=>s[j]===4);
   const failed=(s,i)=>deps[i].some(j=>s[j]===5);
   const fit=(s,i)=>usage(s).every((u,r)=>u+need[i][r]<=cap[r]);
   const next=s=>{
     const out=[];
     for(let i=0;i<3;i++){
       const add=p=>{let t=s.slice();t[i]=p;out.push(t)};
       switch(s[i]){
         case 0: if(ready(s,i)&&fit(s,i))add(1);add(5);break;
         case 1:add(2);add(6);break;
         case 2:add(3);break;
         case 3:add(5);break;
         case 6:add(4);break;
       }
     }
     return out;
   };
   const oracle=(s,i,p)=>{
     const old=s[i];
     if(old===0)return p===5||(p===1&&deps[i].filter(j=>s[j]!==4).length===0&&cap.every((c,r)=>{
       let balance=c-need[i][r];for(let j=0;j<3;j++)if([1,2,3,6].includes(s[j]))balance-=need[j][r];return balance>=0;
     }));
     return [[1,2],[1,6],[2,3],[3,5],[6,4]].some(([a,b])=>old===a&&p===b);
   };
   const seen=new Map([[0,[0,0,0]]]),dist=new Map([[0,0]]);let edges=0,ends=0;
   for(const s of seen.values()){
     assert(usage(s).every((u,r)=>u<=cap[r]),"capacity");
     const moves=next(s),expected=[];
     for(let i=0;i<3;i++)for(let p=0;p<7;p++)if(oracle(s,i,p)){let t=s.slice();t[i]=p;expected.push(encode(t));}
     assert(JSON.stringify(moves.map(encode).sort((a,b)=>a-b))===JSON.stringify(expected.sort((a,b)=>a-b)),"transition oracle");
     const enabled=s.some((p,i)=>holds(p)||(p===0&&(failed(s,i)||(ready(s,i)&&fit(s,i)))));
     assert(enabled||s.every(terminal),"no conditional progress");
     if(s.every(terminal))ends++;
     for(const t of moves){
       edges++;assert(rank(t)<rank(s),"rank");
       const k=encode(t);if(!seen.has(k))seen.set(k,t);
     }
   }
   // Longest path computed in topological rank order, independent of discovery order.
   let longest=0;
   for(const s of [...seen.values()].sort((a,b)=>rank(b)-rank(a))){
     const d=dist.get(encode(s));assert(d!==undefined,"missing path");
     for(const t of next(s)){const k=encode(t);dist.set(k,Math.max(dist.get(k)??0,d+1));}
     longest=Math.max(longest,d);
   }
   assert(longest<=12,"transition bound");
   return {states:seen.size,edges,terminal:ends,maxSteps:longest};
 }
 const pairs=[0,1,2].flatMap(a=>[0,1,2].filter(b=>a!==b).map(b=>[a,b]));
 for(let mask=0;mask<64;mask++){
   const deps=[[],[],[]];pairs.forEach(([a,b],i)=>{if(mask&(1<<i))deps[a].push(b)});
   const remaining=new Set([0,1,2]);for(let p=0;p<3;p++)for(let i=0;i<3;i++)if(deps[i].every(j=>!remaining.has(j)))remaining.delete(i);
   if(remaining.size)continue;
   for(const c0 of [1,2])for(const c1 of [1,2]){
     const cap=[c0,c1],bundles=[];
     for(let a=0;a<=c0;a++)for(let b=0;b<=c1;b++)if(a+b)bundles.push([a,b]);
     for(const a of bundles)for(const b of bundles)for(const c of bundles){
       const r=run(deps,cap,[a,b,c]);statesCount.models++;statesCount.states+=r.states;statesCount.edges+=r.edges;statesCount.terminal+=r.terminal;statesCount.maxSteps=Math.max(statesCount.maxSteps,r.maxSteps);
     }
   }
 }
 // Classic two-bundle partial-acquisition trap: each holds one required unit
 // of a different resource. Atomic bundle admission excludes this state.
 const partial={capacity:[1,1],held:[[1,0],[0,1]],remaining:[[0,1],[1,0]]};
 const free=partial.capacity.map((c,r)=>c-partial.held.reduce((a,h)=>a+h[r],0));
 assert(partial.remaining.every(d=>d.some((n,r)=>n>free[r])),"partial acquisition witness");
 return {scope:"MODEL_ONLY",...statesCount,partialAcquisitionCounterexample:partial};
}
console.log(JSON.stringify(qualifyBundleCancellation()));
