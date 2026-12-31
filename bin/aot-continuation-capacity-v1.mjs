// Bounded abstract reference model: not a backend, allocator, or AOT certification.
// Each actor has two statically indexed slots; cancellation drains through explicit cleanup.
// Progress is existential per state, not a fairness or real-time termination proof.
function verifyContinuationCapacity() {
  const CAPACITY = 2;
  const ACTORS = 2;
  const phases = ['FREE','READY','RUNNING','PARKED','CLEANUP'];
  const initial = Array.from({length:ACTORS},()=>({life:'OPEN',slots:Array(CAPACITY).fill('FREE')}));
  const events = [];
  for(let a=0;a<ACTORS;a++){
    for(const op of ['revoke','reclaim']) events.push({a,op});
    for(let i=0;i<CAPACITY;i++) for(const op of ['allocate','begin','park','wake','finish','cleanup']) events.push({a,i,op});
  }
  const key = JSON.stringify;
  const require = (ok,message) => {if(!ok) throw new Error(message);};
  function step(s,e){
    const n=s.map(x=>({life:x.life,slots:[...x.slots]}));
    const x=n[e.a], p=x.slots[e.i];
    switch(e.op){
      case 'revoke':
        if(x.life==='OPEN'){
          x.life='REVOKED';
          x.slots=x.slots.map(v=>v==='READY'||v==='PARKED'?'CLEANUP':v);
        } break;
      case 'reclaim':
        if(x.life==='REVOKED'&&x.slots.every(v=>v==='FREE'))x.life='RECLAIMED';
        break;
      case 'allocate': if(x.life==='OPEN'&&p==='FREE')x.slots[e.i]='READY';break;
      case 'begin': if(x.life==='OPEN'&&p==='READY'&&!x.slots.includes('RUNNING'))x.slots[e.i]='RUNNING';break;
      case 'park': if(p==='RUNNING')x.slots[e.i]=x.life==='OPEN'?'PARKED':'CLEANUP';break;
      case 'wake': if(x.life==='OPEN'&&p==='PARKED')x.slots[e.i]='READY';break;
      case 'finish': if(p==='RUNNING')x.slots[e.i]='CLEANUP';break;
      case 'cleanup': if(p==='CLEANUP')x.slots[e.i]='FREE';break;
    }
    return n;
  }
  const rank=x=>x.slots.reduce((sum,p)=>sum+({FREE:0,READY:2,RUNNING:2,PARKED:2,CLEANUP:1}[p]),0);
  function check(s,e,n){
    require(n.length===ACTORS,'actor count');
    for(let a=0;a<ACTORS;a++){
      const x=s[a],y=n[a];
      require(y.slots.length===CAPACITY&&y.slots.every(p=>phases.includes(p)),'fixed slot capacity');
      require(['OPEN','REVOKED','RECLAIMED'].includes(y.life),'lifecycle');
      require(y.slots.filter(p=>p==='RUNNING').length<=1,'one running quantum per actor');
      if(y.life!=='OPEN')require(!y.slots.some(p=>p==='READY'||p==='PARKED'),'sealed admission');
      if(y.life==='RECLAIMED')require(y.slots.every(p=>p==='FREE'),'release with live frames');
      if(a!==e.a)require(key(x)===key(y),'peer independence');
      if(x.life==='RECLAIMED')require(key(x)===key(y),'terminal stability');
      if(x.life==='REVOKED'){
        require(y.life!=='OPEN'&&rank(y)<=rank(x),'revoked rank cannot increase');
        if(e.op==='allocate'||e.op==='begin'||e.op==='wake')require(key(x)===key(y),'no new work after revoke');
      }
      if(x.life!==y.life){
        require(a===e.a&&((x.life==='OPEN'&&y.life==='REVOKED'&&e.op==='revoke')||(x.life==='REVOKED'&&y.life==='RECLAIMED'&&e.op==='reclaim'&&rank(x)===0)),'valid lifecycle edge');
      }
      for(let i=0;i<CAPACITY;i++){
        if(x.slots[i]!==y.slots[i]&&y.slots[i]==='FREE')require(x.slots[i]==='CLEANUP'&&e.op==='cleanup'&&e.a===a&&e.i===i,'explicit cleanup required');
      }
    }
  }
  const seen=new Map([[key(initial),initial]]), queue=[initial];
  let transitions=0, progressChecks=0, peerChecks=0;
  for(let q=0;q<queue.length;q++){
    const s=queue[q];
    for(const e of events){
      const n=step(s,e);check(s,e,n);transitions++;peerChecks++;
      const k=key(n);if(!seen.has(k)){seen.set(k,n);queue.push(n);}
    }
    for(let a=0;a<ACTORS;a++) if(s[a].life==='REVOKED'){
      const x=s[a], r=rank(x);
      require(events.filter(e=>e.a===a).some(e=>{const y=step(s,e)[a];return r>0?rank(y)<r:y.life==='RECLAIMED';}),'drain progress exists');
      progressChecks++;
    }
  }
  const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
  const e=(op,i=0,a=0)=>({op,i,a});
  const running=trace(e('allocate'),e('begin'),e('revoke'));
  require(running[0].slots[0]==='RUNNING','running frame retained');
  require(trace(e('allocate'),e('begin'),e('park'),e('revoke'))[0].slots[0]==='CLEANUP','parked frame drains');
  require(trace(e('allocate'),e('begin'),e('revoke'),e('reclaim'))[0].life==='REVOKED','no early reclaim');
  require(trace(e('allocate'),e('begin'),e('revoke'),e('finish'),e('cleanup'),e('reclaim'))[0].life==='RECLAIMED','complete drain');
  require(trace(e('revoke'),e('allocate',0,1))[1].slots[0]==='READY','peer remains live');
  const clone=s=>s.map(x=>({life:x.life,slots:[...x.slots]}));
  const mutations=[
    [running,e('reclaim'),n=>{n[0].life='RECLAIMED';}],
    [running,e('finish'),n=>{n[0].slots[0]='FREE';}],
    [running,e('allocate',1),n=>{n[0].slots[1]='READY';}],
    [initial,e('allocate'),n=>{n[1].slots[0]='READY';}],
    [initial,e('allocate'),n=>{n[0].slots.push('READY');}]
  ];
  for(const [s,event,mutate] of mutations){
    const n=clone(s);mutate(n);let rejected=false;
    try{check(s,event,n);}catch{rejected=true;}
    require(rejected,'mutation escaped verification');
  }
  return {subject:'bounded_reference_model',actors:ACTORS,slots_per_actor:CAPACITY,states:seen.size,transitions,peer_checks:peerChecks,conditional_progress_checks:progressChecks,trace_controls:5,mutation_controls:mutations.length,backend_execution:'NOT_EXECUTED',backend_refinement:'NOT_PROVEN',allocation_measurement:'NOT_EXECUTED',full_aot:'NOT_VERIFIED',zero_gc:'NOT_VERIFIED'};
}
console.log(JSON.stringify(verifyContinuationCapacity()));
