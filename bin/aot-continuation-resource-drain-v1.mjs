// Abstract resource accounting: not actual I/O, compiler or allocator execution.
// Detach/return events assume the external obligation has actually completed.
// Progress is existential, conditional on eventual external completion.
function verifyResourceDrain() {
  const FREE=0,READY=1,RUNNING=2,PARKED=3,CLEANUP=4;
  const OPEN=0,REVOKED=1,RECLAIMED=2;
  const initial={life:OPEN,slots:[{phase:FREE,io:0,borrow:0},{phase:FREE,io:0,borrow:0}]};
  const events=[{op:'revoke'},{op:'reclaim'}];
  for(let i=0;i<2;i++)for(const op of ['allocate','dispatch','park','resume','finish','attach_io','detach_io','borrow','return_borrow','cleanup'])events.push({op,i});
  const key=JSON.stringify;
  function require(ok,msg){if(!ok)throw Error(msg);}
  function step(s,e){
    const n={life:s.life,slots:s.slots.map(x=>({...x}))};
    const x=n.slots[e.i];
    if(e.op==='revoke'){
      if(n.life===OPEN){n.life=REVOKED;for(const y of n.slots)if(y.phase===READY||y.phase===PARKED)y.phase=CLEANUP;}
      return n;
    }
    if(e.op==='reclaim'){if(n.life===REVOKED&&n.slots.every(y=>y.phase===FREE))n.life=RECLAIMED;return n;}
    switch(e.op){
      case 'allocate': if(n.life===OPEN&&x.phase===FREE)x.phase=READY;break;
      case 'dispatch': if(n.life===OPEN&&x.phase===READY&&!n.slots.some(y=>y.phase===RUNNING))x.phase=RUNNING;break;
      case 'park': if(x.phase===RUNNING)x.phase=n.life===OPEN?PARKED:CLEANUP;break;
      case 'resume': if(n.life===OPEN&&x.phase===PARKED&&x.io===0)x.phase=READY;break;
      case 'finish': if(x.phase===RUNNING)x.phase=CLEANUP;break;
      case 'attach_io': if(n.life===OPEN&&x.phase===RUNNING&&!x.io)x.io=1;break;
      case 'detach_io': if(x.io)x.io=0;break;
      case 'borrow': if(n.life===OPEN&&x.phase===RUNNING&&x.borrow<2)x.borrow++;break;
      case 'return_borrow': if(x.borrow)x.borrow--;break;
      case 'cleanup': if(x.phase===CLEANUP&&!x.io&&!x.borrow)x.phase=FREE;break;
    }
    return n;
  }
  function rank(s){return s.slots.reduce((a,x)=>a+(x.phase===FREE?0:x.phase===CLEANUP?1:2)+x.io+x.borrow,0);}
  function check(s,e,n){
    require(n.slots.length===2,'capacity');
    require(n.slots.filter(x=>x.phase===RUNNING).length<=1,'running bound');
    for(let i=0;i<2;i++){
      const x=s.slots[i],y=n.slots[i];
      require(y.phase>=FREE&&y.phase<=CLEANUP&&y.io>=0&&y.io<=1&&y.borrow>=0&&y.borrow<=2,'domain');
      if(y.phase===FREE)require(y.io===0&&y.borrow===0,'free slot obligations');
      if(n.life!==OPEN)require(y.phase!==READY&&y.phase!==PARKED,'revoked ready/parked');
      if(s.life!==OPEN)require(y.io<=x.io&&y.borrow<=x.borrow,'no obligation growth after revoke');
      if(x.phase!==FREE&&y.phase===FREE)require(e.op==='cleanup'&&e.i===i&&x.phase===CLEANUP&&!x.io&&!x.borrow,'explicit clean release');
      if(e.i!==undefined&&e.i!==i)require(key(x)===key(y),'slot independence');
      if(y.io>x.io)require(e.op==='attach_io'&&e.i===i&&s.life===OPEN&&x.phase===RUNNING,'io acquisition');
      if(y.borrow>x.borrow)require(e.op==='borrow'&&e.i===i&&s.life===OPEN&&x.phase===RUNNING,'borrow acquisition');
      if(y.io<x.io)require(e.op==='detach_io'&&e.i===i,'io release');
      if(y.borrow<x.borrow)require(e.op==='return_borrow'&&e.i===i,'borrow release');
    }
    if(n.life===RECLAIMED)require(n.slots.every(x=>x.phase===FREE&&!x.io&&!x.borrow),'reclaim requires quiescence');
    if(s.life===REVOKED)require(n.life!==OPEN&&rank(n)<=rank(s),'drain monotonic');
    if(s.life===RECLAIMED)require(key(s)===key(n),'terminal stability');
    if(s.life!==n.life)require((s.life===OPEN&&n.life===REVOKED&&e.op==='revoke')||(s.life===REVOKED&&n.life===RECLAIMED&&e.op==='reclaim'&&rank(s)===0),'lifecycle edge');
  }
  const queue=[initial],seen=new Set([key(initial)]);
  let transitions=0,progress=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];let canProgress=false;
    for(const e of events){
      const n=step(s,e);check(s,e,n);transitions++;
      if(s.life===REVOKED&&(rank(n)<rank(s)||n.life===RECLAIMED))canProgress=true;
      if(!seen.has(key(n))){seen.add(key(n));queue.push(n);}
    }
    if(s.life===REVOKED){require(canProgress,'conditional drain');progress++;}
  }
  const t=(op,i=0)=>({op,i});
  function trace(es){return es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);}
  const pinned=trace([t('allocate'),t('dispatch'),t('attach_io'),t('borrow'),t('borrow'),t('park'),{op:'revoke'}]);
  require(pinned.slots[0].phase===CLEANUP&&pinned.slots[0].io===1&&pinned.slots[0].borrow===2,'pinned cleanup');
  require(key(step(pinned,t('cleanup')))===key(pinned),'cleanup waits');
  require(key(step(pinned,{op:'reclaim'}))===key(pinned),'reclaim waits');
  const drained=[t('return_borrow'),t('detach_io'),t('return_borrow'),t('cleanup'),{op:'reclaim'}].reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},pinned);
  require(drained.life===RECLAIMED,'drained');
  const running=trace([t('allocate'),t('dispatch'),t('borrow'),{op:'revoke'}]);
  require(running.slots[0].phase===RUNNING&&running.slots[0].borrow===1,'running retained');
  const mutations=[
    [pinned,t('cleanup'),n=>{n.slots[0]={phase:FREE,io:0,borrow:0};}],
    [pinned,{op:'reclaim'},n=>{n.life=RECLAIMED;}],
    [running,t('borrow'),n=>{n.slots[0].borrow++;}],
    [pinned,t('detach_io'),n=>{n.slots[0].borrow--;}],
    [initial,t('allocate'),n=>{n.slots[1].phase=READY;}]
  ];
  for(const [s,e,mutate] of mutations){const n=JSON.parse(key(s));mutate(n);let failed=false;try{check(s,e,n);}catch{failed=true;}require(failed,'mutation control');}
  return {subject:'bounded_reference_model',actors:1,slots:2,io_per_slot:1,borrows_per_slot:2,states:seen.size,transitions,conditional_progress_checks:progress,trace_controls:5,mutation_controls:5,backend_execution:'NOT_EXECUTED'};
}
console.log(JSON.stringify(verifyResourceDrain()));
