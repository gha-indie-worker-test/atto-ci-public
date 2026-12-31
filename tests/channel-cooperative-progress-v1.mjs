// HOST_ONLY finite fair-round model.
function cooperativeProgress(){
  // Each fair round schedules every runnable or suspended task exactly once.
  // Finite abstract reference; no OS/runtime scheduler or atomicity claim.
  const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const key=JSON.stringify;
  function explore(cap,limits,fault=""){
    const initial={sent:[0,0],queue:[],received:[],closed:false,eof:false};
    const total=limits[0]+limits[1];
    const rank=s=>2*total-s.sent[0]-s.sent[1]-s.received.length+Number(!s.eof);
    const terminal=s=>s.eof;
    const states=[initial],seen=new Set([key(initial)]);let rounds=0,steps=0,maxRank=rank(initial);
    function tick(s,task){
      if(task<2){
        if(s.sent[task]===limits[task])return "done";
        if(s.queue.length===cap)return fault==="park_sender"?"park":"yield";
        const id=task*10+s.sent[task]++;
        s.queue.push(id);
        if(s.sent.every((n,i)=>n===limits[i]))s.closed=true;
        return "sent";
      }
      if(s.queue.length){
        s.received.push(s.queue.shift());
        return "read";
      }
      if(s.closed&&fault!=="miss_eof"){s.eof=true;return "eof";}
      return fault==="park_reader"?"park":"yield";
    }
    for(let i=0;i<states.length;i++){
      const s=states[i];if(terminal(s))continue;
      for(const order of orders){
        const n=JSON.parse(key(s));rounds++;
        for(const task of order){
          if(terminal(n))break;
          const result=tick(n,task);steps++;
          if(result==="park")return {violation:true,reason:"carrier parked",state:s,order,task};
        }
        const all=[...n.received,...n.queue],expected=n.sent.flatMap((num,t)=>Array.from({length:num},(_,j)=>t*10+j));
        const valid=n.queue.length<=cap&&all.length===expected.length&&new Set(all).size===all.length&&expected.every(id=>all.includes(id))&&(!n.eof||(n.closed&&n.queue.length===0&&n.received.length===total));
        if(!valid||rank(n)>=rank(s))return {violation:true,reason:"safety or fair-round progress",state:s,order,next:n};
        const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n);}
      }
    }
    return {violation:false,states:states.length,rounds,steps,maxFairRounds:maxRank};
  }
  const normal=[];
  for(let cap=1;cap<=3;cap++)for(let a=1;a<=3;a++)for(let b=1;b<=3;b++)normal.push({cap,limits:[a,b],...explore(cap,[a,b])});
  if(normal.some(x=>x.violation))throw Error("reference progress failed");
  const mutants=["park_sender","park_reader","miss_eof"].map(fault=>({fault,...explore(1,[2,2],fault)}));
  if(mutants.some(x=>!x.violation))throw Error("negative control missed");
  return {configurations:normal.length,states:normal.reduce((n,x)=>n+x.states,0),rounds:normal.reduce((n,x)=>n+x.rounds,0),steps:normal.reduce((n,x)=>n+x.steps,0),mutants,scope:"HOST_ONLY bounded two-producer one-consumer fair-round progress, capacity 1..3, finite 1..3 sends each; no production scheduler or general liveness proof."};
}
console.log(JSON.stringify(cooperativeProgress(),null,2));
