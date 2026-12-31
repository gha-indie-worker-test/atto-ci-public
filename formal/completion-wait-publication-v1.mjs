// Bounded mutex/condition-variable wait abstraction, not a concrete scheduler proof.
function checkWaitPublication() {
  const assert=(x,m)=>{if(!x)throw Error(m)};
  // State: pending reservations, READY entries, sealed, owner wait phase,
  // two producer notification obligations. Exactly one owner invocation.
  // phase 0 entry,1 owns mutex/check,2 asleep,3 runnable,4 ready result,
  // 5 drained result,6 deliberately unsafe gap (mutation only).
  const cap=2, initial=[0,0,0,0,0], key=s=>s.join(",");
  const ops=["enter","check","park","recheck","spurious",...Array.from({length:2},(_,id)=>["reserve","complete","cancel","seal","notify"].map(k=>`${k}:${id}`)).flat()];
  const predicate=s=>s[1]>0||(s[2]===1&&s[0]===0&&s[1]===0);
  function step(s,op,mut=""){
    const t=s.slice(),[p,q,closed,phase,owed]=s;
    if(op==="enter"&&phase===0)t[3]=1;
    else if(op==="check"&&phase===1){
      if(q>0)t[3]=4;
      else if(closed&&p===0&&mut!=="ignore-drain")t[3]=5;
      else t[3]=mut==="split-enrollment"?6:2;
    }else if(op==="park"&&phase===6)t[3]=2;
    else if(op==="recheck"&&phase===3)t[3]=1;
    else if(op==="spurious"&&phase===2)t[3]=3;
    else if(op.includes(":")){
      const [k,id]=op.split(":"), bit=1<<Number(id);
      if(k==="notify"&&(owed&bit)){
        t[4]=owed&~bit;if(phase===2)t[3]=3;
      }else if(phase!==1&&!(owed&bit)){
        if(k==="reserve"&&!closed&&p+q<cap)t[0]++;
        else if(k==="complete"&&p>0){t[0]--;t[1]++;if(mut!=="omit-complete")t[4]|=bit;}
        else if(k==="cancel"&&p>0){t[0]--;if(mut!=="omit-cancel")t[4]|=bit;}
        else if(k==="seal"&&!closed){t[2]=1;if(mut!=="omit-seal")t[4]|=bit;}
      }
    }
    return t;
  }
  function inv(s,t,op){
    const [p,q,closed,phase,owed]=t;
    assert(p>=0&&q>=0&&p+q<=cap&&owed>=0&&owed<=3,"capacity");
    assert(closed>=s[2],"reopened");
    assert(!(phase===2&&predicate(t)&&owed===0),"lost wake: true predicate, sleeping owner, no notification owed");
    if(s[3]===1&&op==="check"){
      if(s[1]>0)assert(phase===4,"READY ignored");
      else if(s[2]&&s[0]===0)assert(phase===5,"drained ignored");
    }
    if(phase===4&&s[3]!==4)assert(s[3]===1&&s[1]>0,"false READY");
    if(phase===5&&s[3]!==5)assert(s[3]===1&&s[2]&&s[0]===0&&s[1]===0,"false drained");
  }
  function explore(mut=""){
    const states=[initial],seen=new Set([key(initial)]);let edges=0,ready=0,drained=0,sleepReady=0,notifyWake=0;
    for(let i=0;i<states.length;i++)for(const op of ops){
      const s=states[i],t=step(s,op,mut);
      try{inv(s,t,op)}catch(e){if(mut)return {witness:e.message,state:s,op,next:t};throw e;}
      edges++;
      if(s[3]!==4&&t[3]===4)ready++;
      if(s[3]!==5&&t[3]===5)drained++;
      if(t[3]===2&&predicate(t))sleepReady++;
      if(s[3]===2&&t[3]===3&&op.startsWith("notify:"))notifyWake++;
      const k=key(t);if(!seen.has(k)){seen.add(k);states.push(t);}
    }
    assert(!mut,"mutation not detected "+mut);
    assert(ready&&drained&&sleepReady&&notifyWake,"vacuous model");
    return {states:states.length,edges,ready,drained,sleepReady,notifyWake};
  }
  const result=explore(),mutants={};
  for(const m of ["split-enrollment","omit-complete","omit-cancel","omit-seal","ignore-drain"])mutants[m]=explore(m);
  return {qualification:"MODEL_ONLY",...result,mutants};
}
const result=checkWaitPublication();
console.log(JSON.stringify(result));
