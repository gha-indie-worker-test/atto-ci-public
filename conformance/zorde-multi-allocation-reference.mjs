// Finite two-owner, two-slot allocator accounting model.
// Slot size units abstract bytes; epochs never wrap. No concurrent implementation claim.
function verify() {
  const CAP=3, MAX_EPOCH=2;
  const initial={free:CAP,slots:[{owner:-1,phase:0,size:0,epoch:0},{owner:-1,phase:0,size:0,epoch:0}],stale:[null,null]};
  const clone=s=>({free:s.free,slots:s.slots.map(x=>({...x})),stale:s.stale.slice()});
  const actions=[];
  for(let i=0;i<2;i++)for(let owner=0;owner<2;owner++){
    for(let size=1;size<=2;size++)actions.push({op:'reserve',i,owner,size});
    for(const op of ['commit','abort','release','stale-release'])actions.push({op,i,owner});
  }
  function step(s,a,mutant) {
    const {i,owner,op,size}=a, x=s.slots[i], t=clone(s), y=t.slots[i];
    switch(op){
      case 'reserve':
        if(x.phase!==0||x.epoch===MAX_EPOCH||s.slots.some(k=>k.owner===owner)||
           (s.free<size&&mutant!=='overcommit'))return null;
        t.free-=size;Object.assign(y,{owner,phase:1,size,epoch:x.epoch+1});return t;
      case 'commit':
        if(x.phase!==1||(x.owner!==owner&&mutant!=='foreign-commit'))return null;
        y.phase=2;return t;
      case 'abort':
        if(x.phase!==1||x.owner!==owner)return null;
        if(mutant!=='lost-refund')t.free+=x.size;
        Object.assign(y,{owner:-1,phase:0,size:0});return t;
      case 'release':
        if(x.phase!==2||x.owner!==owner)return null;
        t.stale[owner]={i,epoch:x.epoch};
        t.free+=x.size;
        Object.assign(y,{owner:-1,phase:0,size:0});return t;
      case 'stale-release':
        if(mutant!=='stale-release'||x.phase!==2||!s.stale[owner]||
           s.stale[owner].i!==i||s.stale[owner].epoch===x.epoch)return null;
        t.free+=x.size;Object.assign(y,{owner:-1,phase:0,size:0});return t;
      default:throw Error('unknown op');
    }
  }
  function invariant(s){
    if(s.free<0||s.free>CAP)throw Error('capacity range');
    if(s.free+s.slots.reduce((n,x)=>n+x.size,0)!==CAP)throw Error('budget conservation');
    const owners=s.slots.filter(x=>x.phase!==0).map(x=>x.owner);
    if(new Set(owners).size!==owners.length)throw Error('duplicate live owner');
    for(const x of s.slots){
      if(x.phase===0&&(x.owner!==-1||x.size!==0))throw Error('free slot residue');
      if(x.phase!==0&&(x.owner<0||x.size<1||x.size>2||x.epoch<1))throw Error('allocation identity');
    }
  }
  function explore(mutant='none'){
    const q=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]),covers=new Set();
    let edges=0,denials=0;
    for(let j=0;j<q.length;j++){
      const {s,trace}=q[j];
      for(const a of actions){
        const n=step(s,a,mutant),x=s.slots[a.i];
        if(n===null){
          denials++;
          if(a.op==='reserve'&&x.phase===0&&s.free<a.size&&x.epoch<MAX_EPOCH&&
             !s.slots.some(k=>k.owner===a.owner))covers.add('budget-denied');
          if(a.op==='commit'&&x.phase===1&&x.owner!==a.owner)covers.add('foreign-commit-denied');
          if(a.op==='stale-release'&&x.phase===2&&s.stale[a.owner]?.i===a.i&&
             s.stale[a.owner].epoch!==x.epoch)covers.add('stale-release-denied');
          continue;
        }
        edges++;
        try{
          invariant(n);
          if(a.op==='commit'&&x.owner!==a.owner)throw Error('foreign commit');
          if(a.op==='stale-release')throw Error('stale release changed live allocation');
          if(JSON.stringify(s.slots[1-a.i])!==JSON.stringify(n.slots[1-a.i]))
            throw Error('unrelated slot changed');
        }catch(e){return {violation:e.message,trace:[...trace,a]};}
        if(n.slots.every(k=>k.phase!==0))covers.add('competing-reservations');
        if(a.op==='abort'&&s.slots[1-a.i].phase!==0)covers.add('abort-with-other-live');
        if(a.op==='release'&&s.slots[1-a.i].phase!==0)covers.add('release-with-other-live');
        const key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);q.push({s:n,trace:[...trace,a]});}
      }
    }
    return {states:q.length,edges,denials,covers:[...covers].sort()};
  }
  const baseline=explore();
  if(baseline.violation||baseline.covers.length!==6)throw Error('baseline failed: '+JSON.stringify(baseline));
  const mutants={};
  for(const m of ['overcommit','foreign-commit','lost-refund','stale-release']){
    const r=explore(m);if(!r.violation)throw Error('undetected mutant '+m);mutants[m]=r;
  }
  return {scope:'finite two-owner accounting, no production concurrency or allocator refinement',baseline,mutants};
}
console.log(JSON.stringify(verify()));
