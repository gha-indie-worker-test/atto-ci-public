// Run with node; reference-only state graph.
function run() {
  // Finite reference: two slots, capacity 3 bytes, generation 0..2.
  // Sequential schedules of atomic operations, not native concurrency proof.
  const cap=3, maxGen=2;
  const initial={phase:0,slots:[{state:0,n:0,g:0},{state:0,n:0,g:0}]};
  const key=JSON.stringify;
  const total=s=>s.slots.reduce((a,b)=>a+b.n,0);
  function assert(x,m){if(!x)throw Error(m);}
  const events=[];
  for(let i=0;i<2;i++){
    for(let n=0;n<=4;n++)events.push({op:"reserve",i,n});
    for(let g=0;g<=3;g++)for(const op of ["publish","cancel","consume"])events.push({op,i,g});
  }
  events.push({op:"close"},{op:"retire"});
  function transition(s,e,mutant=""){
    const t={phase:s.phase,slots:s.slots.map(x=>({...x}))};
    if(e.op==="close"){if(s.phase===0)t.phase=1;return t;}
    if(e.op==="retire"){if(s.phase===1&&(total(s)===0||mutant==="early_retire"))t.phase=2;return t;}
    const x=t.slots[e.i];
    if(e.op==="reserve"){
      if(s.phase===0&&x.state===0&&x.g<maxGen&&e.n>0&&(e.n<=cap-total(s)||mutant==="overbudget")){
        x.state=1;x.n=e.n;x.g++;
      }
    }else if(x.g===e.g||mutant==="stale"){
      if(e.op==="publish"&&x.state===1)x.state=2;
      if((e.op==="cancel"&&x.state===1)||(e.op==="consume"&&x.state===2)){x.state=0;x.n=0;}
    }
    return t;
  }
  function valid(s){
    return s.phase>=0&&s.phase<=2&&total(s)<=cap&&s.slots.every(x=>x.g>=0&&x.g<=maxGen&&x.state>=0&&x.state<=2&&(x.state===0?x.n===0:x.n>0&&x.g>0))&&(s.phase!==2||total(s)===0);
  }
  const seen=new Map([[key(initial),initial]]), queue=[initial];
  let edges=0, stale=0, race=0, retired=0, mutation=new Set();
  for(let cursor=0;cursor<queue.length;cursor++){
    const s=queue[cursor];assert(valid(s),"invalid state");
    for(const e of events){
      edges++;
      const t=transition(s,e);assert(valid(t),"invariant");
      if(s.phase===2){assert(key(s)===key(t),"retired changed");retired++;}
      if(e.i!==undefined&&e.op!=="reserve"&&e.g!==s.slots[e.i].g){
        assert(key(s)===key(t),"stale token changed state");stale++;
        if(key(transition(s,e,"stale"))!==key(s))mutation.add("stale");
      }
      if(!valid(transition(s,e,"overbudget")))mutation.add("overbudget");
      if(!valid(transition(s,e,"early_retire")))mutation.add("early_retire");
      const k=key(t);if(!seen.has(k)){seen.set(k,t);queue.push(t);}
    }
    for(let i=0;i<2;i++)if(s.slots[i].state===1){
      const g=s.slots[i].g,n=s.slots[i].n;
      const p={op:"publish",i,g},c={op:"cancel",i,g},d={op:"consume",i,g};
      const cp=transition(transition(s,c),p);
      const pc=transition(transition(s,p),c);
      assert(cp.slots[i].state===0&&total(cp)===total(s)-n,"cancel wins");
      assert(pc.slots[i].state===2&&total(pc)===total(s),"publish wins");
      const end=transition(pc,d);
      assert(key(end)===key(cp),"eventual equivalent release");
      assert(key(transition(end,d))===key(end),"duplicate consume");
      assert(key(transition(cp,c))===key(cp),"duplicate cancel");
      race+=2;
    }
  }
  assert(mutation.size===3,"mutation control coverage");
  return {states:seen.size,edges,stale,retired,race,mutationControls:mutation.size,scope:"finite atomic schedules; no guest or concurrent runtime execution"};
}
console.log(JSON.stringify(run()));
