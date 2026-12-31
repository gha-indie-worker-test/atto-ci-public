// Bounded two-phase throw/cancel dispatch model; not a compiler execution receipt.
function verifyExceptionalDispatch() {
  // Restricted model: three already-entered frames, safe synchronous cleanups,
  // an original throw or cancellation, with an optional ordinary catch.
  // No runtime continuation, allocation, cleanup-failure or suspension claim.
  const kinds=["D","N","R"]; // defer, delegate, consume
  const lists=[[],...kinds.map(k=>[k]),...kinds.flatMap(k=>kinds.map(j=>[k,j]))];
  const modes=["throw-uncaught","throw-catch-middle","throw-catch-root","cancel"];
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const owner=(slot)=>Number(slot.id.split(":")[0]);
  const original="E0";
  function plan(fs,mode,mut=""){
    const catchAt=mode==="throw-catch-middle"?1:mode==="throw-catch-root"?0:-1;
    const affected=fs.slice(catchAt+1).reverse();
    const all=affected.flatMap(f=>[...f.slots].reverse());
    const trace=[],states=new Map(all.map(s=>[s.id,"live"])),pending=[];
    function release(s){if(states.get(s.id)==="released")throw Error("double release");states.set(s.id,"released");trace.push(["release",s.id]);}
    for(const frame of affected){
      for(const s of [...frame.slots].reverse()){
        if(owner(s)!==frame.id)throw Error("owner mismatch");
        if(s.k==="D"){trace.push(["defer",s.id]);release(s);}
        else if(mode==="cancel"||(catchAt>=0&&mut!=="eager"))release(s);
        else {states.set(s.id,"pinned");pending.push(s);}
      }
      trace.push(["body-exit",frame.id]);
    }
    let handled=false;
    for(const s of pending){
      if(handled){release(s);continue;}
      if(states.get(s.id)!=="pinned")throw Error("retired invocation");
      let err=mut==="replace"?"E1":original;
      trace.push(["recover",s.id,err]);
      if(s.k==="N"){
        trace.push(["next",s.id,err]);
        if(mut==="replay")trace.push(["next",s.id,err]);
      }else{trace.push(["consume",s.id]);handled=true;}
      release(s);
    }
    if([...states.values()].some(x=>x!=="released"))throw Error("unretired capture");
    for(const f of affected)trace.push(["retire",f.id]);
    trace.push(catchAt>=0?["catch",catchAt,original]:mode==="cancel"?["cancel"]:handled?["recovered"]:["escape",original]);
    return trace;
  }
  function oracle(fs,mode){
    const stop=mode==="throw-catch-middle"?1:mode==="throw-catch-root"?0:-1;
    const trace=[],recover=[];
    for(let i=fs.length-1;i>stop;i--){
      const slots=fs[i].slots;
      for(let j=slots.length-1;j>=0;j--){
        const {id,k}=slots[j];
        if(k==="D")trace.push(["defer",id],["release",id]);
        else if(stop!==-1||mode==="cancel")trace.push(["release",id]);
        else recover.push({id,k});
      }
      trace.push(["body-exit",i]);
    }
    const winner=recover.findIndex(s=>s.k==="R");
    for(let i=0;i<recover.length;i++){
      const {id,k}=recover[i];
      if(winner===-1||i<=winner){
        trace.push(["recover",id,"E0"]);
        trace.push(k==="N"?["next",id,"E0"]:["consume",id]);
      }
      trace.push(["release",id]);
    }
    for(let i=fs.length-1;i>stop;i--)trace.push(["retire",i]);
    trace.push(stop!==-1?["catch",stop,"E0"]:mode==="cancel"?["cancel"]:winner!==-1?["recovered"]:["escape","E0"]);
    return trace;
  }
  const counts={cases:0,eager:0,replay:0,replace:0};
  for(const a of lists)for(const b of lists)for(const c of lists)for(const mode of modes){
    const fs=[a,b,c].map((ks,id)=>({id,slots:ks.map((k,i)=>({k,id:id+":"+i}))}));
    const want=oracle(fs,mode);
    if(!same(plan(fs,mode),want))throw Error("trace mismatch");
    counts.cases++;
    for(const mut of ["eager","replay","replace"])if(!same(plan(fs,mode,mut),want))counts[mut]++;
  }
  if(Object.entries(counts).some(([k,v])=>v===0))throw Error("ineffective mutation control");
  return counts;
}
console.log(JSON.stringify(verifyExceptionalDispatch()));
