// HOST_ONLY complete reachable finite-state closure, not real concurrent runtime or guest proof.
import {test} from 'node:test';
function verifySelectCommitModel() {
  const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
  const slot=()=>({phase:0,hold:0,stamp:0});
  const initial={generation:0,stopped:false,stock:15,remaining:1,slots:[slot(),slot()]};
  const masks=[[3],[3,5,6,9,10,12]];
  const setSlot=(s,i,x)=>({...s,slots:s.slots.map((v,j)=>i===j?x:v)});
  function step(s,a,mutant="none"){
    const {op,i=0,mask=0}=a,x=s.slots[i],other=s.slots[1-i];
    if(op==="refill")return {...s,stock:15};
    if(op==="stop")return s.stopped?s:{...s,stopped:true,slots:s.slots.map(v=>v.phase===2?v:{...v,phase:3,hold:0})};
    if(op==="restart")return s.stopped&&s.generation<1?{...initial,generation:s.generation+1,stock:s.stock,slots:[slot(),slot()]}:s;
    if(s.stopped)return s;
    if(op==="reserve"){
      if(x.phase!==0||x.stamp>=2||s.remaining===0||!masks[i].includes(mask))return s;
      if((s.stock&mask)!==mask||(other.hold&mask)!==0){
        if(mutant!=="partial-all"||i!==0||(s.stock&mask)===0)return s;
        return setSlot(s,i,{phase:1,hold:s.stock&mask&~other.hold,stamp:x.stamp+1});
      }
      return setSlot(s,i,{phase:1,hold:mask,stamp:x.stamp+1});
    }
    if(op==="cancel"||op==="abort"){
      if(x.phase>=2)return s;
      return setSlot(s,i,{...x,phase:op==="cancel"?3:0,hold:mutant==="cancel-leak"&&op==="cancel"?x.hold:0});
    }
    if(op==="commit"||op==="stale-stamp"||op==="stale-generation"){
      const epoch=op==="stale-generation"?s.generation-1:s.generation;
      const stamp=op==="stale-stamp"?x.stamp-1:x.stamp;
      if(x.phase!==1||((epoch!==s.generation||stamp!==x.stamp)&&mutant!=="ignore-token"))return s;
      if(s.remaining===0&&mutant!=="stale-policy")return setSlot(s,i,{...x,phase:3,hold:0});
      const y=setSlot(s,i,{...x,phase:2,hold:0});
      return {...y,stock:s.stock&~x.hold,remaining:s.remaining-1};
    }
    return s;
  }
  const actions=[{op:"refill"},{op:"stop"},{op:"restart"}];
  for(let i=0;i<2;i++){
    for(const mask of masks[i])actions.push({op:"reserve",i,mask});
    for(const op of ["cancel","abort","commit","stale-stamp","stale-generation"])actions.push({op,i});
  }
  function check(s,n,a){
    ensure(n.remaining>=0&&n.remaining<=1,"shared limit");
    ensure((n.slots[0].hold&n.slots[1].hold)===0,"double reservation");
    for(let i=0;i<2;i++){
      const x=n.slots[i];
      ensure(x.phase===1?masks[i].includes(x.hold):x.hold===0,"partial/leaked reservation");
      ensure((x.hold&n.stock)===x.hold,"reserved absent data");
      if(n.stopped)ensure(x.hold===0,"STOP retained reservation");
    }
    if(a.op.startsWith("stale"))ensure(s===n,"stale token committed");
    if(a.op!=="refill"&&a.op!=="commit")ensure(s.stock===n.stock,"noncommit consumed stock");
    if(a.op==="commit"&&s.stock!==n.stock){
      ensure(s.slots[a.i].phase===1&&n.slots[a.i].phase===2,"commit without reservation");
      ensure((s.stock^n.stock)===s.slots[a.i].hold,"partial consumption");
      ensure(s.remaining-n.remaining===1,"commit charge");
    }
    if(a.op==="restart"&&n!==s){ensure(n.generation===s.generation+1&&n.remaining===1,"restart identity");}
    else if(a.op!=="commit")ensure(s.remaining===n.remaining,"loser charged policy");
    ensure(n.slots.filter(x=>x.phase===2).length<=1,"multiple winners on shared once credit");
  }
  function explore(mutant,maxStates=100000){
    let front=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]),edges=0;
    let depth=0;
    while(front.length){
      depth++;
      const next=[];
      for(const {s,trace} of front)for(const a of actions){
        const n=step(s,a,mutant);edges++;
        try{check(s,n,a)}catch(e){return {violation:e.message,trace:[...trace,a],states:seen.size,edges};}
        const key=JSON.stringify(n);
        if(!seen.has(key)){
          ensure(seen.size<maxStates,'state-space budget exceeded; no proof');
          seen.add(key);next.push({s:n,trace:[...trace,a]});
        }
      }
      front=next;
    }
    return {states:seen.size,edges,depth,remainingFrontier:front.length};
  }
  const good=explore("none");ensure(!good.violation,JSON.stringify(good));
  ensure(good.remainingFrontier===0 && good.states>820 && good.edges===good.states*actions.length,"incomplete transition closure");
  let budgetRejected=false;try{explore("none",10)}catch(e){budgetRejected=e.message.includes("state-space budget exceeded");}
  ensure(budgetRejected,"incomplete exploration must fail closed");
  const mutants={};
  for(const m of ["partial-all","cancel-leak","ignore-token","stale-policy"]){
    const x=explore(m);mutants[m]=x;ensure(x.violation,"mutation survived "+m);
  }
  return {good,mutants};
}

test('select reservation safety and mutant counterexamples',()=>console.log(JSON.stringify(verifySelectCommitModel())));
