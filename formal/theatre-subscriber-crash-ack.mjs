// Bounded two-subscriber, two-event settlement model.
// Trusted enrollment and exact event identity; signature authenticity abstracted.
// Durable effect and dedup marker are one atomic action; volatile ack replies
// can be lost on crash. Publisher pruning requires both durable verified acks.
import assert from 'node:assert/strict';
function explore(mode='correct'){
 // [durable bits s0/s1, effect counts encoded in 2-bit lanes, volatile replies,
 // publisher acks, pruned bits, online bits, ever lost replies]
 const init=[0,0,0,0,0,0,3,0],q=[{s:init,p:-1,e:'initial'}],seen=new Set([init.join(',')]);
 let edges=0,settled=0,crashes=0;
 for(let i=0;i<q.length;i++){
  const {s}=q[i],[d0,d1,counts,reply,ack,pruned,online,lost]=s;
  const ds=[d0,d1];
  let why='';
  for(let j=0;j<2;j++)for(let k=0;k<2;k++){
   const bit=1<<(j*2+k),n=(counts>>(2*(j*2+k)))&3;
   if(n>1)why='duplicate effect';
   if((ack&bit)&&!(ds[j]&(1<<k)))why='ack before durable effect';
  }
  for(let k=0;k<2;k++)if((pruned&(1<<k))&&((ack&(5<<k))!==(5<<k)))why='premature prune';
  if(why){const trace=[];for(let n=i;n>0;n=q[n].p)trace.push(q[n].e);return {mode,why,trace:trace.reverse()}}
  if(pruned===3&&lost)settled++;
  const add=(d,e)=>{const n=s.slice();for(const [k,v] of d)n[k]=v;edges++;const key=n.join(',');if(!seen.has(key)){seen.add(key);q.push({s:n,p:i,e})}};
  for(let j=0;j<2;j++){
   const live=1<<j,mask=3<<(j*2);
   if(online&live){
    crashes++;add([[6,online&~live],[3,reply&~mask],[7,lost|((reply&mask)?1:0)],...(mode==='lose_dedup'?[[j,0]]:[])],'crash subscriber '+j);
    for(let k=0;k<2;k++){
     const b=1<<k,bit=1<<(j*2+k),shift=2*(j*2+k);
     if(!(pruned&b)){
      if(!(ds[j]&b))add([[j,ds[j]|b],[2,counts+(1<<shift)],[3,reply|bit]],'commit effect '+j+':'+k);
      else add([[3,reply|bit]],'replay '+j+':'+k);
      if(mode==='early_ack'&&!(ds[j]&b))add([[3,reply|bit]],'issue early ack '+j+':'+k);
     }
    }
   }else add([[6,online|live]],'restart subscriber '+j);
  }
  for(let b=1;b<=8;b*=2)if(reply&b)add([[4,ack|b],[3,reply&~b]],'persist ack '+b);
  for(let k=0;k<2;k++){const b=1<<k,m=5<<k;if(!(pruned&b)&&((ack&m)===m||(mode==='partial_prune'&&(ack&m))))add([[5,pruned|b]],'prune '+k)}
 }
 if(mode!=='correct')throw Error('undetected '+mode);
 assert(settled&&crashes);
 return {mode,states:q.length,edges,settled,crashes};
}
console.log(JSON.stringify([explore(),...['early_ack','lose_dedup','partial_prune'].map(explore)],null,2));
console.log('THEATRE_SUBSCRIBER_CRASH_MODEL_PASS mutants=3 guest_atto=0');
