// Bounded refinement of explicit lifetime tombstones to certified prefix reclamation.
function model(){
  const ids=6, max=3, streams=2, cap=2;
  const bit=i=>1<<i, stream=i=>Math.floor(i/max), seq=i=>i%max+1;
  const has=(mask,i)=>(mask&bit(i))!==0;
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const clone=s=>JSON.parse(JSON.stringify(s));
  const start={prefix:[0,0],seen:0,pending:0,queue:[]};
  const actions=[];
  for(let i=0;i<ids;i++)for(const op of ["reserve","commit","rollback","deliver"])actions.push({op,i});
  for(let stream=0;stream<streams;stream++)for(let through=1;through<=max;through++)
    for(const authorized of [true,false])actions.push({op:"seal",stream,through,authorized});
  const prefixMask=p=>Array.from({length:ids},(_,i)=>seq(i)<=p[stream(i)]?bit(i):0).reduce((a,b)=>a|b,0);
  const pop=n=>Array.from({length:ids},(_,i)=>has(n,i)?1:0).reduce((a,b)=>a+b,0);
  function step(s,a,compact,mutant=""){
    const t=clone(s), i=a.i;
    if(a.op==="reserve"){
      if((mutant!=="ignore-prefix"&&seq(i)<=t.prefix[stream(i)])||has(t.seen,i)||
         pop(t.pending)+t.queue.length>=cap)return t;
      t.seen|=bit(i);t.pending|=bit(i);
    }else if(a.op==="commit"&&has(t.pending,i)){
      t.pending&=~bit(i);t.queue.push(i);
    }else if(a.op==="rollback"&&has(t.pending,i)){
      t.pending&=~bit(i);
    }else if(a.op==="deliver"&&t.queue[0]===i){
      t.queue.shift();
    }else if(a.op==="seal"&&(a.authorized||mutant==="untrusted-seal")&&a.through>t.prefix[a.stream]){
      const target=mutant==="cross-stream-seal"?1-a.stream:a.stream;
      t.prefix[target]=a.through;
      if(compact){
        t.seen=mutant==="clear-all"?0:t.seen&~prefixMask(t.prefix);
        if(mutant==="drop-live"){t.pending&=~prefixMask(t.prefix);t.queue=t.queue.filter(i=>!has(prefixMask(t.prefix),i));}
      }
    }
    return t;
  }
  function equivalent(ref,compact){
    const pm=prefixMask(ref.prefix);
    const live=ref.queue.reduce((m,i)=>m|bit(i),ref.pending);
    return eq(ref.prefix,compact.prefix)&&ref.pending===compact.pending&&eq(ref.queue,compact.queue)&&
      (compact.seen&pm)===0&&(ref.seen&~pm)===compact.seen&&
      ((ref.seen|pm)===(compact.seen|pm))&&
      (live&~ref.seen)===0&&new Set(ref.queue).size===ref.queue.length&&
      ref.queue.every(i=>!has(ref.pending,i))&&pop(ref.pending)+ref.queue.length<=cap;
  }
  const work=[[start,start]], seen=new Set([JSON.stringify(work[0])]);
  const mutants=["ignore-prefix","clear-all","drop-live","cross-stream-seal","untrusted-seal"];
  const killed=new Set();let edges=0,sealLive=0,reclaimed=0,denied=0,reserves=0,deliveries=0;
  for(let k=0;k<work.length;k++){
    const [r,c]=work[k];if(!equivalent(r,c))throw Error("invariant");
    for(const a of actions){
      const nr=step(r,a,false),nc=step(c,a,true);edges++;
      if(!equivalent(nr,nc))throw Error("refinement "+JSON.stringify({r,c,a,nr,nc}));
      if(eq(r,nr))denied++;
      else if(a.op==="reserve")reserves++;
      else if(a.op==="deliver")deliveries++;
      else if(a.op==="seal"){
        reclaimed+=pop(c.seen)-pop(nc.seen);
        if((r.pending|r.queue.reduce((m,i)=>m|bit(i),0))&prefixMask(nr.prefix))sealLive++;
      }
      for(const m of mutants)if(!killed.has(m)&&!equivalent(nr,step(c,a,true,m)))killed.add(m);
      const pair=[nr,nc],key=JSON.stringify(pair);
      if(!seen.has(key)){seen.add(key);work.push(pair);}
    }
  }
  if(killed.size!==mutants.length||!sealLive||!reclaimed||!reserves||!deliveries)throw Error("coverage");
  return {states:seen.size,edges,denied,reserves,deliveries,sealLive,reclaimedTombstonesAcrossEdges:reclaimed,mutants:[...killed].sort()};
}
console.log(JSON.stringify(model(),null,2));
