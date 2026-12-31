// Abstract desired-state rollback: two clients, four revisions, binary desired and observed values.
// Assumes atomic compare-and-append, immutable history, bounded nonreused revision IDs.
// Rollback publishes new desired state, not an external effect. Not a production storage or guest proof.
function verify(mutant="none"){
 const limit=3, initial={history:[0],requests:[null,null],observed:0};
 const key=JSON.stringify, queue=[initial], seen=new Set([key(initial)]);
 let edges=0,applied=0,stale=0,exhausted=0,sameValue=0,competing=0,observations=0;
 const assert=(b,m)=>{if(!b)throw Error(m)};
 const copy=s=>({history:s.history.slice(),requests:s.requests.map(r=>r&&r.slice()),observed:s.observed});
 const add=t=>{edges++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t)}};
 function rollback(s,c){
  const t=copy(s),r=s.requests[c],g=s.history.length-1;
  if(!r)return t;
  const [expected,target]=r;
  if((expected!==g&&mutant!=="ignore_expected")||g===limit)return t;
  if(mutant==="reuse_generation")t.history[g]=s.history[target];
  else t.history.push(mutant==="wrong_target"?s.history[g]:s.history[target]);
  if(mutant==="direct_effect")t.observed=s.history[target];
  t.requests[c]=null;
  return t;
 }
 for(let i=0;i<queue.length;i++){
  const s=queue[i],g=s.history.length-1;
  assert(g>=0&&g<=limit,"generation bound");
  for(let v=0;v<2;v++){
   const t=copy(s);t.observed=v;add(t);observations++;
   if(g<limit){const u=copy(s);u.history.push(v);add(u);}
  }
  for(let c=0;c<2;c++){
   if(!s.requests[c])for(let target=0;target<g;target++){
    const t=copy(s);t.requests[c]=[g,target];add(t);
   }
   if(s.requests[c]){
    const t=copy(s);t.requests[c]=null;add(t);
    const [expected,target]=s.requests[c],u=rollback(s,c);
    if(expected!==g||g===limit){
     assert(key(u)===key(s),"stale or exhausted rollback mutated state");
     if(expected!==g)stale++;else exhausted++;
    }else{
     applied++;
     assert(u.history.length===s.history.length+1,"rollback did not allocate fresh generation");
     assert(s.history.every((v,j)=>u.history[j]===v),"immutable history changed");
     assert(u.history[g+1]===s.history[target],"wrong historical desired value");
     assert(u.observed===s.observed,"rollback directly mutated observation");
     assert(u.requests[c]===null&&key(u.requests[1-c])===key(s.requests[1-c]),"request isolation");
     if(s.history[g]===s.history[target])sameValue++;
     if(s.requests[1-c]?.[0]===g){
      competing++;
      assert(key(rollback(u,1-c))===key(u),"competing rollback admitted after generation advanced");
     }
    }
    add(u);
   }
  }
 }
 assert(applied&&stale&&exhausted&&sameValue&&competing,"vacuous coverage");
 return {states:seen.size,edges,applied,stale,exhausted,sameValue,competing,observations};
}
function run(log){
 const expected={ignore_expected:"stale or exhausted rollback mutated state",reuse_generation:"rollback did not allocate fresh generation",wrong_target:"wrong historical desired value",direct_effect:"rollback directly mutated observation"};
 const result=verify();
 for(const [m,w] of Object.entries(expected)){let caught=false;try{verify(m)}catch(e){if(e.message!==w)throw e;caught=true}if(!caught)throw Error("surviving mutant "+m)}
 log(JSON.stringify({...result,mutants:4}));
}
run(console.log);
