// Finite-state model: two tasks, three distinct exclusive resources.
// No external waits, fairness claim, or ordinary nested actor-state guards.
// Waiters cannot run until their requested lock becomes free.
import test from 'node:test';
import assert from 'node:assert/strict';
function lockModel(ordered=true){
 const init={held:[0,0],wait:[-1,-1]},queue=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]);let transitions=0;
 const owners=(s,l)=>s.held.findIndex(m=>Boolean(m&(1<<l)));
 for(let i=0;i<queue.length;i++){const {s,trace}=queue[i];
  if(s.wait.every((l,t)=>l>=0&&owners(s,l)===1-t))return {states:seen.size,transitions,deadlock:true,trace};
  const next=(t,label,held,wait)=>{const u={held:[...s.held],wait:[...s.wait]};u.held[t]=held;u.wait[t]=wait;transitions++;const k=JSON.stringify(u);if(!seen.has(k)){seen.add(k);queue.push({s:u,trace:[...trace,`task ${t}: ${label}`]});}};
  for(let t=0;t<2;t++){
   const mask=s.held[t],w=s.wait[t];
   if(w>=0){if(owners(s,w)<0)next(t,`granted ${w}`,mask|(1<<w),-1);continue;}
   for(let l=0;l<3;l++){
    if(mask&(1<<l)){next(t,`release ${l}`,mask&~(1<<l),-1);continue;}
    if(ordered&&(mask>>l)!==0)continue;
    if(owners(s,l)<0)next(t,`acquire ${l}`,mask|(1<<l),-1);
    else next(t,`wait ${l}`,mask,l);
   }
  }
 }
 return {states:seen.size,transitions,deadlock:false};
}
test('strict ranked acquisition excludes a two-task lock cycle',()=>{
 const result=lockModel(true);
 assert.equal(result.deadlock,false);
 assert.ok(result.states>20);
});
test('dropping order yields a reachable circular wait',()=>{
 const result=lockModel(false);
 assert.equal(result.deadlock,true);
 assert.ok(result.trace.length>0);
});
