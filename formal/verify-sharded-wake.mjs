// Bounded abstraction of scan/reset/notify on independent shard ledgers.
// Publications may become visible before their notification. One owner, two
// shards, one publication per shard. No memory model, deadline or fairness claim.
function explore(mode){
 const initial={stage:"start",ready:0,pending:0,dirty:false,used:0};
 const key=JSON.stringify,q=[{s:initial,path:[]}],seen=new Set([key(initial)]);
 let edges=0;
 for(let i=0;i<q.length;i++){
  const {s,path}=q[i];
  for(const op of ["start","scan0","scan1","check","spurious","publish0","publish1","notify0","notify1"]){
   const n={...s};let ok=false;
   if(op==="start"&&s.stage==="start"){n.stage="scan0";n.dirty=false;ok=true;}
   if(op==="scan0"&&s.stage==="scan0"){n.stage=s.ready&1?"ran":"scan1";ok=true;}
   if(op==="scan1"&&s.stage==="scan1"){n.stage=s.ready&2?"ran":"check";ok=true;}
   if(op==="check"&&s.stage==="check"){
    if(mode==="late-reset")n.dirty=false;
    n.stage=n.dirty?"start":"wait";ok=true;
   }
   if(op==="spurious"&&s.stage==="wait"){n.stage="start";ok=true;}
   if(op.startsWith("publish")&&s.stage!=="ran"){
    const b=1<<Number(op.at(-1));if(!(s.used&b)){n.used|=b;n.ready|=b;n.pending|=b;ok=true;}
   }
   if(op.startsWith("notify")&&s.stage!=="ran"){
    const b=1<<Number(op.at(-1));if(s.pending&b){
      n.pending&=~b;
      if(mode!=="drop-notify"){n.dirty=true;if(s.stage==="wait"&&mode!=="miss-wake")n.stage="start";}
      ok=true;
    }
   }
   if(!ok)continue;edges++;
   // If all ready publications have finished notification, sleeping is invalid.
   // Pending notifications are explicit progress obligations, not silently atomic.
   if(n.stage==="wait"&&n.ready!==0&&n.pending===0)return {mode,states:seen.size,edges,witness:[...path,op]};
   const k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,path:[...path,op]});}
  }
 }
 return {mode,states:seen.size,edges,witness:null};
}
const results=["correct","late-reset","drop-notify","miss-wake"].map(explore);
if(results[0].witness||results.slice(1).some(x=>!x.witness))throw Error("sharded wake invariant");
// Finite exhaustive check of ready-mask dispatch choice and cursor progression.
let choices=0;
for(let n=1;n<=8;n++)for(let cursor=0;cursor<n;cursor++)for(let ready=1;ready<(1<<n);ready++){
 const order=Array.from({length:n},(_,i)=>(cursor+i)%n);
 const selected=order.find(k=>ready&(1<<k));
 if(selected===undefined)throw Error("ready mask");
 const next=(selected+1)%n;
 if(next<0||next>=n||order.slice(0,order.indexOf(selected)).some(k=>ready&(1<<k)))throw Error("cursor");
 // With this mask fixed, each persistently ready shard is dispatched within n turns.
 let c=cursor,seen=0;
 for(let i=0;i<n;i++){let k=Array.from({length:n},(_,j)=>(c+j)%n).find(k=>ready&(1<<k));seen|=1<<k;c=(k+1)%n;}
 if(seen!==ready)throw Error("fixed-mask coverage");
 choices++;
}
console.log(JSON.stringify({results,choices}));
console.log("ATTO_SHARDED_WAKE_PASS mutants=3 choices="+choices);
