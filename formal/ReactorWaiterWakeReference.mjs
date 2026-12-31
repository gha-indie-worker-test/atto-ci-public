// Bounded abstract one-permit/two-waiter protocol; not runtime refinement.
// Atomic serialized steps; sticky notification spans registration-to-park.
// No weak-memory, starvation, actual dispatcher, or eventual scheduling proof.
function explore(mutant='') {
  // One shared permit, two contenders, one initial external holder.
  // Atomic abstract transitions under a serialized memory model.
  const start={owner:2,epoch:0,closed:false,w:[{p:'ready',v:0,free:false,wake:false},{p:'ready',v:0,free:false,wake:false}],external:true};
  const actions=[{k:'release_external'},{k:'close'},...Array.from({length:2},(_,i)=>['observe','commit','arm','park','release','cancel'].map(k=>({k,i}))).flat()];
  const key=s=>JSON.stringify(s),clone=s=>JSON.parse(key(s));
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  function signal(s){for(const w of s.w){if(w.p==='armed')w.wake=true;else if(w.p==='parked')w.p='ready';}}
  function release(s){s.owner=-1;s.epoch++;if(mutant!=='no-signal')signal(s);}
  function step(s,a){const t=clone(s),i=a.i,w=t.w[i];
    if(a.k==='release_external'&&t.external){t.external=false;release(t);}
    else if(a.k==='close'&&!t.closed){t.closed=true;t.epoch++;signal(t);}
    else if(w){
      if(a.k==='observe'&&w.p==='ready'){if(t.closed)w.p='done';else{w.p='observed';w.v=t.epoch;w.free=t.owner===-1;w.wake=false;}}
      else if(a.k==='commit'&&w.p==='observed'&&w.free){
        if(!t.closed&&(mutant==='blind-commit'||(t.owner===-1&&w.v===t.epoch))){t.owner=i;t.epoch++;w.p='held';}
        else w.p=t.closed?'done':'ready';
      }else if(a.k==='arm'&&w.p==='observed'&&!w.free){
        if(mutant!=='stale-arm'&&(t.closed||t.owner===-1||w.v!==t.epoch))w.p=t.closed?'done':'ready';
        else{w.p='armed';w.wake=false;}
      }else if(a.k==='park'&&w.p==='armed'){
        w.p=w.wake&&mutant!=='drop-wake'?'ready':'parked';w.wake=false;
      }else if(a.k==='release'&&w.p==='held'){w.p='done';release(t);}
      else if(a.k==='cancel'&&['ready','observed','armed','parked'].includes(w.p)){w.p='done';w.wake=false;}
    }
    return t;
  }
  const seen=new Set(),todo=[start];let transitions=0,staleCommits=0,armRaces=0,stickyWakes=0,parkedWakes=0;
  while(todo.length){
    const s=todo.pop(),id=key(s);if(seen.has(id))continue;seen.add(id);
    const holders=s.w.map((w,i)=>w.p==='held'?i:-1).filter(i=>i>=0);
    assert(holders.length+(s.external?1:0)<=1,'double reservation');
    assert(s.owner===(s.external?2:(holders[0]??-1)),'ownership conservation');
    for(const w of s.w){
      assert(!(w.p==='parked'&&(s.owner===-1||s.closed)),'lost wakeup');
      assert(!(w.p==='armed'&&!w.wake&&(s.owner===-1||s.closed)),'lost wakeup');
    }
    for(const a of actions){
      const t=step(s,a);transitions++;
      const w=s.w[a.i],u=t.w[a.i];
      if(a.k==='commit'&&w?.p==='observed'&&w.free&&!s.closed&&w.v!==s.epoch){assert(u.p!=='held','stale reservation committed');staleCommits++;}
      if(a.k==='arm'&&w?.p==='observed'&&!w.free&&(s.closed||s.owner===-1||w.v!==s.epoch)){assert(u.p!=='armed','stale arm registered');armRaces++;}
      if(a.k==='park'&&w?.p==='armed'&&w.wake){assert(u.p==='ready','sticky wake lost');stickyWakes++;}
      if((a.k==='release_external'&&s.external)||(a.k==='release'&&w?.p==='held')||(a.k==='close'&&!s.closed)){for(let i=0;i<2;i++)if(s.w[i].p==='parked'){assert(t.w[i].p==='ready','parked waiter not signalled');parkedWakes++;}}
      if(!seen.has(key(t)))todo.push(t);
    }
  }
  assert(staleCommits&&armRaces&&stickyWakes&&parkedWakes,'vacuous coverage');
  return {states:seen.size,transitions,staleCommits,armRaces,stickyWakes,parkedWakes};
}
const result=explore(),negative=[];
for(const m of ['blind-commit','stale-arm','drop-wake','no-signal']){
 let err;try{explore(m)}catch(e){err=e.message}
 if(!err)throw Error('mutant escaped '+m);negative.push([m,err]);
}
console.log(JSON.stringify({result,negative}));
