// Abstract sequentially-consistent recorder oracle: two actor slots, two attempts per actor, one restart each. No weak-memory or production refinement proof.
function check(mode="valid"){
 const init=()=>({gen:0,seq:0,pending:null,visible:null,loss:0});
 const initial=[init(),init()];
 const seen=new Set(), queue=[initial];let edges=0,bad=0,observed=0,loss=0,restarts=0;
 for(let i=0;i<queue.length;i++){
  const state=queue[i],k=JSON.stringify(state);if(seen.has(k))continue;seen.add(k);
  for(let a=0;a<2;a++){
   const s=state[a];
   if(s.visible && (!s.visible.done||s.visible.actor!==a||s.visible.gen!==s.gen||s.visible.seq>=s.seq))bad++;
   if(s.visible)observed++;
   if(s.loss)loss++;
   const next=[];
   if(s.seq<2){
    if(!s.pending&&!s.visible){
     const p={actor:a,gen:s.gen,seq:s.seq,done:false};
     next.push({...s,seq:s.seq+1,pending:p,visible:mode==="early_visible"?p:null});
    }else if(s.loss<2)next.push({...s,seq:s.seq+1,loss:s.loss+1});
   }
   if(s.pending){
    const p=s.pending;
    if(p.gen===s.gen||mode==="stale_commit")next.push({...s,pending:null,visible:{...p,actor:mode==="cross_actor"?1-a:a,done:true}});
    else next.push({...s,pending:null});
   }
   if(s.visible)next.push({...s,visible:null});
   if(s.gen===0){restarts++;next.push({...s,gen:1,visible:null,pending:mode==="stale_commit"?s.pending:null});}
   for(const n of next){const ns=state.slice();ns[a]=n;edges++;if(!seen.has(JSON.stringify(ns)))queue.push(ns);}
  }
 }
 return {states:seen.size,edges,bad,observed,loss,restarts};
}
const results=Object.fromEntries(['valid','early_visible','stale_commit','cross_actor'].map(m=>[m,check(m)]));
if(results.valid.bad||!results.valid.loss||!results.valid.observed||!results.valid.restarts||Object.entries(results).some(([m,r])=>m!=='valid'&&!r.bad))throw Error('failed oracle');
console.log(JSON.stringify(results));
