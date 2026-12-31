// Host-only bounded model of atomic durable debit + request journal; no real store or transport.
function durableModel(){
 const E=2, empty=()=>[-1,0];
 const init={epoch:0,up:true,quorum:true,records:[0,0],balance:0,acks:[0,0],pending:[empty(),empty()]};
 const key=s=>JSON.stringify(s), replace=(xs,i,x)=>xs.map((v,j)=>i===j?x:v);
 const assert=(v,m)=>{if(!v)throw Error(m)};
 function edges(s,mut="none"){
  const out=[],emit=(op,t,info={})=>out.push([op,t,info]);
  if(s.epoch<E&&s.quorum)emit("transfer",{...s,epoch:s.epoch+1,records:mut==="loseLedger"?[0,0]:s.records});
  emit("quorum",{...s,quorum:!s.quorum});
  if(s.up)emit("crash",{...s,up:false,records:mut==="loseLedger"?[0,0]:s.records});
  else emit("recover",{...s,up:true});
  for(let i=0;i<2;i++){
   const [epoch,payload]=s.pending[i], old=s.records[i];
   if(epoch===-1){
    for(let p=1;p<=2;p++)emit("submit",{...s,pending:replace(s.pending,i,[s.epoch,p])});
   }else{
    emit("drop",{...s,pending:replace(s.pending,i,empty())});
    if(s.up&&(s.quorum||mut==="ignoreQuorum")&&(epoch===s.epoch||mut==="ignoreEpoch")){
     if(old===0)emit("commit",{...s,records:replace(s.records,i,payload),balance:s.balance+payload}, {i,epoch,payload});
     else if(old===payload){
      if(mut==="doubleApply")emit("replay",{...s,balance:s.balance+payload},{i,epoch,payload});
      else emit("replay",{...s,acks:replace(s.acks,i,payload),pending:replace(s.pending,i,empty())},{i,epoch,payload});
     }else if(mut==="replaceConflict")emit("conflict",{...s,records:replace(s.records,i,payload),balance:s.balance-old+payload},{i,epoch,payload});
     else emit("conflict",{...s,pending:replace(s.pending,i,empty())},{i,epoch,payload});
     if(old===payload||mut==="earlyAck")emit("ack",{...s,acks:replace(s.acks,i,payload),pending:replace(s.pending,i,empty())},{i,epoch,payload});
    }
   }
  }
  return out;
 }
 function invariant(s){return s.balance===s.records.reduce((a,b)=>a+b,0)&&s.acks.every((v,i)=>v===0||v===s.records[i]);}
 function transition(s,op,t,info){
  if(!invariant(t)||t.epoch<s.epoch)return false;
  for(let i=0;i<2;i++)if(s.records[i]!==0&&t.records[i]!==s.records[i])return false;
  if(["commit","replay","ack"].includes(op)&&(!s.up||!s.quorum||info.epoch!==s.epoch))return false;
  if(op==="commit")return s.records[info.i]===0&&t.records[info.i]===info.payload&&t.balance===s.balance+info.payload;
  if(op==="replay"||op==="conflict"||op==="ack")return t.balance===s.balance&&JSON.stringify(t.records)===JSON.stringify(s.records);
  return t.balance===s.balance;
 }
 const seen=new Set([key(init)]),queue=[init],counts={states:0,transitions:0,commit:0,replay:0,conflict:0,ack:0,unknownOutcome:0};
 const muts=Object.fromEntries(["loseLedger","ignoreEpoch","ignoreQuorum","doubleApply","replaceConflict","earlyAck"].map(m=>[m,0]));
 for(let j=0;j<queue.length;j++){
  const s=queue[j];counts.states++;assert(invariant(s),"state mismatch");
  if(s.records.some((v,i)=>v!==0&&s.acks[i]===0))counts.unknownOutcome++;
  for(const [op,t,info] of edges(s)){
   assert(transition(s,op,t,info),"invalid "+op);counts.transitions++;
   if(Object.hasOwn(counts,op))counts[op]++;
   const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
  }
  for(const m of Object.keys(muts))for(const [op,t,info] of edges(s,m))if(!transition(s,op,t,info))muts[m]++;
 }
 for(const [m,n] of Object.entries(muts))assert(n>0,"unobserved "+m);
 return {...counts,mutationWitnesses:muts};
}
console.log(JSON.stringify(durableModel(),null,2));
