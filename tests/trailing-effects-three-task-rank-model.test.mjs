// Bounded abstract three-task, four-exclusive-resource model.
// Acyclic wait graph is not general liveness or starvation freedom.
// No actor, external I/O, timeout, or compiler-refinement claim.
import test from 'node:test';
import assert from 'node:assert/strict';
function explore(ordered=true){
  const init={held:[0,0,0],wait:[-1,-1,-1]};
  const key=s=>s.held.join(",")+";"+s.wait.join(",");
  const q=[init],seen=new Set([key(init)]);let transitions=0,blocked=0,cycle=false;
  const owner=(s,l)=>s.held.findIndex(m=>(m&(1<<l))!==0);
  function cycleFrom(s,start){
    const path=new Set();let t=start;
    while(t>=0 && s.wait[t]>=0){if(path.has(t))return true;path.add(t);t=owner(s,s.wait[t]);}
    return false;
  }
  for(let i=0;i<q.length;i++){
    const s=q[i];
    for(let l=0;l<4;l++)if(s.held.filter(m=>m&(1<<l)).length>1)throw Error("exclusive ownership");
    if(s.wait.some(w=>w>=0))blocked++;
    if(s.wait.some((_,t)=>cycleFrom(s,t))){cycle=true;break;}
    const add=(t,h,w)=>{const n={held:s.held.slice(),wait:s.wait.slice()};n.held[t]=h;n.wait[t]=w;transitions++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n)}};
    for(let t=0;t<3;t++){
      const h=s.held[t],w=s.wait[t];
      if(w>=0){if(ordered&&(h>>w)!==0)throw Error("non-increasing wait");if(owner(s,w)<0)add(t,h|(1<<w),-1);continue}
      for(let l=0;l<4;l++){
        if(h&(1<<l)){add(t,h&~(1<<l),-1);continue}
        if(ordered&&(h>>l)!==0)continue;
        if(owner(s,l)<0)add(t,h|(1<<l),-1);else add(t,h,l);
      }
    }
  }
  return {states:seen.size,transitions,blocked,cycle};
}
test('ranked acquisition prevents all reachable two- and three-task wait cycles',()=>{
  assert.deepEqual(explore(true),{"states":5206,"transitions":22635,"blocked":4950,"cycle":false});
  assert.equal(explore(false).cycle,true);
});
