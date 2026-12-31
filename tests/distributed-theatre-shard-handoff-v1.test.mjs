import { test } from 'node:test';

// Finite HOST_ONLY shard authority/restore/commit model. Two physical nodes,
// three authority epochs, two logical request IDs. Old handles remain
// available in every epoch; there is no assumption of physical teardown.
// A single atomic durable authority is assumed, not implemented or proved.
function explore(mutant='none') {
  const maxEpoch=3, nodes=[0,1], epochs=[1,2,3], requests=[0,1];
  const initial={epoch:1,owner:0,candidate:-1,restored:-1,version:0,receipts:0};
  const key=s=>JSON.stringify(s);
  const queue=[initial],seen=new Set([key(initial)]);
  let transitions=0;
  const assert=(ok,why)=>{if(!ok)throw Error(why)};
  const events=[];
  for(const node of nodes){
    events.push({kind:'handoff',node});
    for(const epoch of epochs){
      events.push({kind:'publish',node,epoch});
      for(const version of [0,1,2])events.push({kind:'restore',node,epoch,version});
      for(const request of requests)events.push({kind:'commit',node,epoch,request});
    }
  }
  function step(s,e){
    const n={...s};
    if(e.kind==='handoff'&&s.owner!==-1&&e.node!==s.owner&&s.epoch<maxEpoch){
      n.epoch++;n.owner=-1;n.candidate=e.node;n.restored=-1;
    }
    if(e.kind==='restore'&&s.owner===-1&&e.node===s.candidate&&e.epoch===s.epoch&&
       (e.version===s.version||mutant==='stale_restore')){
      n.restored=e.version;
    }
    if(e.kind==='publish'&&s.owner===-1&&e.node===s.candidate&&e.epoch===s.epoch&&
       (s.restored===s.version||mutant==='early_publish')){
      n.owner=e.node;n.candidate=-1;n.restored=-1;
    }
    if(e.kind==='commit'&&s.owner===e.node&&(s.epoch===e.epoch||mutant==='stale_epoch')&&
       (!(s.receipts&(1<<e.request))||mutant==='repeat_effect')){
      n.receipts|=1<<e.request;n.version++;
    }
    return n;
  }
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    assert(s.epoch>=1&&s.epoch<=maxEpoch,'epoch range');
    assert((s.owner===-1)===(s.candidate!==-1),'authority phase');
    assert(s.version===Number(Boolean(s.receipts&1))+Number(Boolean(s.receipts&2)),'receipt conservation');
    for(const e of events){
      const n=step(s,e);transitions++;
      assert(n.epoch>=s.epoch,'epoch monotonicity');
      assert(n.version>=s.version&&(n.receipts&s.receipts)===s.receipts,'durable monotonicity');
      if(e.kind==='commit'){
        if(s.owner!==e.node||s.epoch!==e.epoch)assert(key(n)===key(s),'stale commit');
        if(s.receipts&(1<<e.request))assert(n.version===s.version,'duplicate effect');
      }
      if(e.kind==='restore'&&e.version!==s.version)assert(key(n)===key(s),'stale restoration');
      if(e.kind==='publish'&&n.owner!==s.owner)assert(s.restored===s.version,'publication before restore');
      if(!seen.has(key(n))){seen.add(key(n));queue.push(n);}
    }
  }
  return {states:seen.size,transitions,epochs:maxEpoch,requests:requests.length};
}
test('bounded shard handoff preserves fenced authority and durable receipts',()=>{
  const result=explore();
  const controls={stale_epoch:'stale commit',repeat_effect:'duplicate effect',stale_restore:'stale restoration',early_publish:'publication before restore'};
  for(const [mutant,expected] of Object.entries(controls)){
    let rejected=false;
    try{explore(mutant)}catch(e){if(e.message!==expected)throw e;rejected=true;}
    if(!rejected)throw Error('surviving mutant '+mutant);
  }
  console.log(JSON.stringify({...result,mutants:Object.keys(controls)}));
});
