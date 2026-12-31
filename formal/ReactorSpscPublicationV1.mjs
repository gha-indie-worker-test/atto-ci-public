// SPSC reactor submission ring: bounded abstract happens-before exploration.
// Run with node formal/ReactorSpscPublicationV1.mjs.
// Single producer and consumer, capacity two, four items; no counter wrap.
// Not a C++ memory-model proof, scheduler integration, or progress proof.
function verifySpsc() {
  // Abstract release/acquire SPSC ring. One producer, one consumer.
  // Sequence numbers do not wrap; physical indices wrap at capacity two.
  // Visibility frontiers model HB, not all C++ executions.
  const cap=2, total=4;
  const initial={w:0,t:0,r:0,h:0,ph:0,ct:0,reuseHB:0,dataHB:0,slots:[-1,-1]};
  const key=s=>JSON.stringify(s);
  function explore(mutant=""){
    const todo=[initial], seen=new Set([key(initial)]);
    let edges=0, drained=0, reuses=0;
    function push(s,n,op){
      edges++;
      if(n.h>n.r||n.r>n.t||n.t>n.w||n.w-n.h>cap) throw Error("capacity/order violation: "+op);
      if(n.w-n.t>1||n.r-n.h>1) throw Error("more than one in-flight local operation");
      const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
    }
    for(let i=0;i<todo.length;i++){
      const s=todo[i];
      if(s.h===total)drained++;
      // Cache observations can lag, but are monotonic; acquire establishes
      // visibility only through the release sequence actually observed.
      for(let h=s.ph;h<=s.h;h++) push(s,{...s,ph:h,reuseHB:mutant==="relaxed-head"?s.reuseHB:h},"load head");
      for(let t=s.ct;t<=s.t;t++) push(s,{...s,ct:t,dataHB:mutant==="relaxed-tail"?s.dataHB:t},"load tail");
      if(s.w===s.t && s.w<total && (s.w-s.ph<cap || mutant==="ignore-full")){
        if(s.w>=cap){reuses++;if(s.reuseHB<=s.w-cap)throw Error("overwrite without consumer release/acquire");}
        const slots=s.slots.slice();slots[s.w%cap]=s.w;
        push(s,{...s,w:s.w+1,slots},"write");
      }
      if(s.t<s.w)push(s,{...s,t:s.w},"release tail");
      if(s.r===s.h && s.r<s.ct){
        if(s.dataHB<=s.r)throw Error("read without producer release/acquire");
        if(s.slots[s.r%cap]!==s.r)throw Error("wrong generation or FIFO");
        push(s,{...s,r:s.r+1},"read");
      }
      if(s.h<s.r)push(s,{...s,h:s.r},"release head");
    }
    if(!drained||!reuses)throw Error("vacuous exploration");
    return {states:seen.size,edges,drained,reuses};
  }
  const result=explore(),controls={};
  for(const m of ["relaxed-head","relaxed-tail","ignore-full"]){
    try {explore(m);} catch(e){controls[m]=e.message;continue;}
    throw Error("mutant survived "+m);
  }
  return {...result,controls};
}
console.log(JSON.stringify(verifySpsc()));
