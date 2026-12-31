// Finite abstract identity-level refinement of merged #1512. Not production scheduler code.
// Target remains eligible, unique, and resident until selected; atomic operations only.
function verifyReadyIdentityRefinement(){
  const ids=[0,1,2,3,4], target=0, cap=4;
  const key=q=>q.join(",");
  const states=new Map(), work=[];
  function seed(q){
    if(q.includes(target)){const k=key(q);if(!states.has(k)){states.set(k,q);work.push(q);}}
    if(q.length===cap)return;
    for(const id of ids)if(!q.includes(id))seed([...q,id]);
  }
  seed([]);
  const mutants={frontAdmission:0,frontRequeue:0,skipHead:0,duplicateAdmission:0,wrongRemoval:0};
  let transitions=0,services=0,otherDispatch=0,nonterminal=0,rankDrops=0;
  const rank=q=>q.indexOf(target);
  function expected(q,op,id){
    if(op==="admit")return q.length<cap&&!q.includes(id)?[...q,id]:q;
    if(op==="remove")return id!==target&&q.includes(id)?q.filter(x=>x!==id):q;
    if(op==="dispatch")return q[0]===target?null:q.slice(1);
    if(op==="requeue")return q[0]===target?null:[...q.slice(1),q[0]];
    return q;
  }
  function actual(q,op,id,mutant){
    const a=q.slice();
    if(op==="admit"){
      if(a.length<cap&&(!a.includes(id)||mutant==="duplicateAdmission")){
        if(mutant==="frontAdmission")a.unshift(id);else a.push(id);
      }
    }else if(op==="remove"){
      const i=a.indexOf(id);
      if(id!==target&&i>=0)a.splice(mutant==="wrongRemoval"?0:i,1);
    }else if(op==="dispatch"||op==="requeue"){
      const i=mutant==="skipHead"&&a.length>1?1:0;
      const [chosen]=a.splice(i,1);
      if(chosen===target)return null;
      if(op==="requeue"){if(mutant==="frontRequeue")a.unshift(chosen);else a.push(chosen);}
    }
    return a;
  }
  function check(q,op,id,a){
    const e=expected(q,op,id);
    if(e===null||a===null)return e===a;
    if(key(e)!==key(a)||a.length>cap||new Set(a).size!==a.length||!a.includes(target))return false;
    if(rank(a)>rank(q))return false;
    if(op==="dispatch"||op==="requeue")return rank(a)===rank(q)-1;
    return true;
  }
  for(const q of work){
    const ops=[["dispatch",null],["requeue",null],["stutter",null],...ids.flatMap(id=>[["admit",id],["remove",id]])];
    for(const [op,id] of ops){
      const a=actual(q,op,id,null);transitions++;
      if(!check(q,op,id,a))throw Error("baseline mismatch "+JSON.stringify({q,op,id,a}));
      if(a===null)services++;
      else{
        nonterminal++;
        if(!states.has(key(a)))throw Error("unclosed state universe");
        if(rank(a)<rank(q))rankDrops++;
        if(op==="dispatch"||op==="requeue")otherDispatch++;
      }
      for(const name of Object.keys(mutants))if(!check(q,op,id,actual(q,op,id,name)))mutants[name]++;
    }
  }
  if(states.size!==141||transitions!==1833||!Object.values(mutants).every(x=>x>0)||services!==82||otherDispatch!==200||rankDrops!==384)throw Error("coverage mismatch");
  return {states:states.size,transitions,services,otherDispatch,nonterminal,rankDrops,mutants};
}
console.log('READY_LIST_IDENTITY_PASS',JSON.stringify(verifyReadyIdentityRefinement()));
