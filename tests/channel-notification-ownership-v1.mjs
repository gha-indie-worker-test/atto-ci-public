// Bounded reference model for shared native channel notification lifetime.
function notificationOwnershipModel(){
  // Bounded abstract lifetime protocol: 3 independent notification batches.
  // One waiter and 2 logical notification IDs, no concurrent dispatch or user cycles.
  const key=JSON.stringify;
  const initial={channel:true,waiter:true,batches:[0,0,0],called:0,issued:0};
  const ops=[{op:"destroy"},{op:"unsubscribe"}];
  for(let i=0;i<3;i++){
    for(const op of ["capture","dispatch","discard"])ops.push({op,i});
    for(let j=0;j<3;j++)ops.push({op:"move",i,j});
  }
  function abstract(s,e){
    const n={...s,batches:[...s.batches]};
    const {op,i,j}=e;
    if(op==="destroy")n.channel=false;
    if(op==="unsubscribe"&&s.channel)n.waiter=false;
    if(op==="capture"&&s.channel&&s.waiter&&!s.batches[i]&&s.issued<2)n.batches[i]=++n.issued;
    if(op==="dispatch"&&s.batches[i]){n.called|=1<<(s.batches[i]-1);n.batches[i]=0;}
    if(op==="discard")n.batches[i]=0;
    if(op==="move"&&i!==j){n.batches[j]=s.batches[i];n.batches[i]=0;}
    if(!n.channel&&!n.batches.some(Boolean))n.waiter=false;
    return n;
  }
  const start={channel:true,waiter:true,batches:[{id:0,count:0,lease:false},{id:0,count:0,lease:false},{id:0,count:0,lease:false}],called:0,issued:0,alive:true};
  function step(s,e,fault){
    const n={...s,batches:s.batches.map(b=>({...b}))};
    const {op,i,j}=e,b=n.batches[i];
    if(op==="destroy")n.channel=false;
    if(op==="unsubscribe"&&s.channel)n.waiter=false;
    if(op==="capture"&&s.channel&&s.waiter&&!b.count&&s.issued<2){b.id=++n.issued;b.count=1;b.lease=true;}
    if(op==="dispatch"&&b.count){if(b.id)n.called|=1<<(b.id-1);b.id=0;b.count=0;b.lease=false;}
    if(op==="discard"){b.id=0;b.count=0;b.lease=false;}
    if(op==="move"&&(i!==j||fault==="self_move_loses")){
      n.batches[j]={...b};n.batches[i]={id:fault==="copy_move"?b.id:0,count:fault==="stale_count"?b.count:0,lease:fault==="copy_move"?b.lease:false};
      if(fault==="lose_lease")n.batches[j].lease=false;
    }
    const roots=n.channel||n.batches.some(b=>b.lease);
    n.alive=roots||(fault==="self_cycle"&&s.alive&&n.waiter);
    if(!n.alive)n.waiter=false;
    return n;
  }
  function project(s){
    if(s.alive!==(s.channel||s.batches.some(b=>b.id!==0)))return null;
    if(s.batches.some(b=>b.count!==Number(b.id!==0)||b.lease!==(b.id!==0)))return null;
    const ids=s.batches.map(b=>b.id).filter(Boolean);
    if(new Set(ids).size!==ids.length||ids.some(id=>(s.called&(1<<(id-1)))!==0))return null;
    return {channel:s.channel,waiter:s.waiter,batches:s.batches.map(b=>b.id),called:s.called,issued:s.issued};
  }
  function explore(fault=""){
    const todo=[{s:start,parent:-1,e:null}],seen=new Set([key(start)]);let edges=0,detached=false,reclaimed=false;
    for(let i=0;i<todo.length;i++){
      const s=todo[i].s,a=project(s);if(!a)throw Error("invalid reached state");
      detached ||= !s.channel&&s.alive;reclaimed ||= !s.alive;
      for(const e of ops){
        const b=step(s,e,fault),p=project(b),want=abstract(a,e);edges++;
        if(!p||key(p)!==key(want)){const trace=[e];for(let j=i;todo[j].parent>=0;j=todo[j].parent)trace.push(todo[j].e);return {violation:true,edges,trace:trace.reverse()}}
        const k=key(b);if(!seen.has(k)){seen.add(k);todo.push({s:b,parent:i,e})}
      }
    }
    if(!detached||!reclaimed)throw Error("missing lifetime outcomes");
    return {violation:false,states:todo.length,edges,detached,reclaimed};
  }
  const normal=explore(),faults=["self_cycle","stale_count","copy_move","lose_lease","self_move_loses"].map(fault=>({fault,...explore(fault)}));
  if(normal.violation||faults.some(f=>!f.violation))throw Error("model or mutation failure");
  return {normal,faults,scope:"HOST_ONLY abstract reference; three batches, two once-issued notification IDs, one waiter. No production concurrent proof."};
}
console.log(JSON.stringify(notificationOwnershipModel(),null,2));
