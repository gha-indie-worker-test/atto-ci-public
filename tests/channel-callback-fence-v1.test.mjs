// HOST_ONLY: bounded single-owner callback-handle lifecycle, not C++ memory-model verification.
import {test} from 'node:test';
function checkCallbackFence(){
  const initial={locked:false,active:0,next:1,retired:0,pending:[]};
  const ids=s=>[s.active,s.retired,...s.pending].filter(x=>x!==0);
  const count=(s,i)=>ids(s).filter(x=>x===i).length;
  const actions=["lock","unlock","register","snapshot","retire","release","fire0","fire1"];
  function transition(s,a,mutant){
    let n={...s,pending:[...s.pending]},external=false,delivery=0;
    if(a==="lock"&&!s.locked)n.locked=true;
    else if(a==="unlock"&&s.locked)n.locked=false;
    else if(a==="register"&&s.locked&&!s.active&&s.next<=2){n.active=s.next;n.next++;}
    else if(a==="snapshot"&&s.locked&&s.active&&s.pending.length<2){
      n.pending.push(s.active);
      if(mutant==="copy_under_lock")external=true;
    }else if(a==="retire"&&s.locked&&s.active&&!s.retired){
      if(mutant!=="drop_under_lock")n.retired=s.active;
      n.active=0;
    }else if(a==="release"&&!s.locked&&s.retired)n.retired=0;
    else if((a==="fire0"||a==="fire1")&&!s.locked){
      const i=Number(a.at(-1));
      if(i<s.pending.length){
        delivery=s.pending[i];n.pending.splice(i,1);external=true;
        // Model a callback that attempts retirement of its exact registration.
        if(s.active===delivery||(mutant==="stale_close"&&s.active!==0)){
          n.active=0;
        }
      }
    }
    if(external&&s.locked)return {error:"target code under own lock"};
    for(const i of [1,2])if(count(s,i)>0&&count(n,i)===0&&s.locked)
      return {error:"last target reference destroyed under own lock"};
    if(delivery&&s.active!==delivery&&n.active!==s.active)return {error:"stale delivery retired newer registration"};
    if(n.pending.length>2||n.next>3||ids(n).some(i=>i>=n.next))return {error:"invalid generation"};
    return {n};
  }
  function explore(mutant){
    const seen=new Set([JSON.stringify(initial)]),queue=[{s:initial,t:[]}];let edges=0;
    for(let i=0;i<queue.length;i++){
      const {s,t}=queue[i];for(const a of actions){edges++;const r=transition(s,a,mutant);
        if(r.error)return {states:seen.size,edges,error:r.error,trace:[...t,a]};
        const key=JSON.stringify(r.n);if(!seen.has(key)){seen.add(key);queue.push({s:r.n,t:[...t,a]});}
      }
    }
    return {states:seen.size,edges,frontier:0};
  }
  const good=explore("none");if(good.error)throw Error(JSON.stringify(good));
  const mutants={};for(const m of ["copy_under_lock","drop_under_lock","stale_close"]){mutants[m]=explore(m);if(!mutants[m].error)throw Error("undetected "+m)}
  return {good,mutants};
}

test('callback target references and stale retirement',()=>console.log(JSON.stringify(checkCallbackFence())));
