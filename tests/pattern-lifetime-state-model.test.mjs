// HOST ONLY: finite reachability and transition checks for a candidate closed Pattern slot.
function verifyPatternLifetime() {
  // Abstract one-slot, sequential model; finite generation and lease counters
  // deliberately force exhaustion. No runtime concurrency or pointer proof.
  const G=3,L=2, owners=[1,2];
  const initial={owner:0,gen:0,serial:0,loan:0};
  const key=s=>[s.owner,s.gen,s.serial,s.loan].join(",");
  const eq=(a,b)=>key(a)===key(b);
  const need=(b,m)=>{if(!b)throw Error(m)};
  const events=[];
  for(const a of owners)events.push({op:"alloc",a});
  for(const a of owners)for(let g=0;g<=G;g++){
    for(const op of ["borrow","read","free","move"])events.push({op,a,g});
    for(let t=0;t<=L;t++)for(const op of ["loan_read","end"])events.push({op,a,g,t});
  }
  const step=(s,e,mut="")=>{
    let next={...s};let ok=false;
    const auth=s.owner!==0&&s.owner===e.a&&(mut==="ignore_generation"||s.gen===e.g);
    if(e.op==="alloc"){
      if(s.owner===0&&s.gen<G){next={owner:e.a,gen:s.gen+1,serial:0,loan:0};ok=true;}
    }else if(auth){
      switch(e.op){
        case "read":ok=true;break;
        case "borrow":
          if(s.loan===0&&(s.serial<L||mut==="reuse_lease")){
            next.serial=mut==="reuse_lease"?1:s.serial+1;next.loan=next.serial;ok=true;
          }break;
        case "loan_read":ok=s.loan!==0&&s.loan===e.t;break;
        case "end":if(s.loan!==0&&s.loan===e.t){next.loan=0;ok=true;}break;
        case "free":if(s.loan===0||mut==="free_live"){next.owner=0;next.loan=0;ok=true;}break;
        case "move":if(s.loan===0&&s.gen<G){next={owner:3-s.owner,gen:mut==="keep_generation"?s.gen:s.gen+1,serial:0,loan:0};ok=true;}break;
      }
    }
    return {ok,s:next};
  };
  const seen=new Map([[key(initial),initial]]),queue=[initial];let edges=0,denied=0,stale=0,reads=0,exhausted=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    need(s.gen>=0&&s.gen<=G&&s.serial>=0&&s.serial<=L&&s.loan>=0&&s.loan<=s.serial,"counter range");
    need(s.owner!==0||s.loan===0,"free live loan");
    need(s.owner===0||s.gen>0,"live generation");
    need(s.loan===0||s.loan===s.serial,"lease identity");
    for(const e of events){
      const r=step(s,e),n=r.s;edges++;
      // Independent admission relation, written as a disjoint event predicate.
      const same=s.owner===e.a&&s.gen===e.g;
      const active=same&&s.loan>0&&e.t===s.loan;
      const admitted=e.op==="alloc"?s.owner===0&&s.gen<G:
        e.op==="read"?same:
        e.op==="borrow"?same&&s.loan===0&&s.serial<L:
        e.op==="loan_read"||e.op==="end"?active:
        e.op==="free"?same&&s.loan===0:
        e.op==="move"?same&&s.loan===0&&s.gen<G:false;
      need(r.ok===admitted,"admission mismatch");
      if(!r.ok){denied++;need(eq(s,n),"denial mutated state");}
      if(e.op!=="alloc"&&!same){need(!r.ok,"stale/foreign admitted");stale++;}
      if(r.ok&&(e.op==="read"||e.op==="loan_read")){reads++;need(eq(s,n),"read mutated");}
      if(s.gen===G&&(e.op==="alloc"||e.op==="move")){need(!r.ok,"generation wrapped");exhausted++;}
      if(r.ok&&(e.op==="free"||e.op==="move"))need(s.loan===0,"live loan reclaimed");
      if(r.ok&&(e.op==="alloc"||e.op==="move"))need(n.gen===s.gen+1&&n.loan===0&&n.serial===0,"incarnation not renewed");
      if(r.ok&&e.op==="borrow")need(n.serial===s.serial+1&&n.loan===n.serial,"lease replay");
      if(r.ok&&e.op==="end")need(n.loan===0&&n.serial===s.serial,"lease state reset");
      if(!seen.has(key(n))){seen.set(key(n),n);queue.push(n);}
    }
  }
  const controls=[
    step({owner:1,gen:2,serial:0,loan:0},{op:"read",a:1,g:1},"ignore_generation").ok,
    step({owner:1,gen:1,serial:1,loan:1},{op:"free",a:1,g:1},"free_live").ok,
    step({owner:1,gen:1,serial:2,loan:0},{op:"borrow",a:1,g:1},"reuse_lease").s.loan===1,
    step({owner:1,gen:1,serial:0,loan:0},{op:"move",a:1,g:1},"keep_generation").s.gen===1
  ];
  need(controls.every(Boolean),"fault control not detected");
  return {states:seen.size,eventsPerState:events.length,transitions:edges,denied,staleOrForeign:stale,reads,generationExhaustionChecks:exhausted,weakeningWitnesses:controls.length};
}
console.log(JSON.stringify(verifyPatternLifetime()));
