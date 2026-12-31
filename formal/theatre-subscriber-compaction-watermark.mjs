// MODEL ONLY: bounded ordered stream, authenticated immutable event identity and atomic durable effect/dedup assumed. No production delivery, unbounded liveness or storage rollback proof.
function explore(n,bug="none"){
  // Fixed authenticated stream, monotonically assigned immutable sequence
  // numbers 1..n. Old deliveries can remain in flight after publisher prune.
  // Persistent: effect set, subscriber dedup rows, contiguous watermark,
  // publisher ack/pruned sets. Volatile: pending acknowledgements.
  const full=(1<<n)-1,initial=[0,0,0,0,0,0,0],q=[{s:initial,p:-1,e:"initial"}],seen=new Set([initial.join(",")]);let edges=0;const cover={};
  for(let j=0;j<q.length;j++){
    const {s}=q[j],[published,effects,dedup,watermark,pending,ack,pruned]=s;
    const prefix=(1<<watermark)-1;
    const bad=(why,attempt)=>{const trace=[];for(let k=j;k>=0;k=q[k].p)trace.push(q[k].e);return {n,bug,why,attempt,trace:trace.reverse()}};
    const add=(e,changes)=>{const t=s.slice();for(const [k,v] of changes)t[k]=v;edges++;cover[e]=(cover[e]||0)+1;const key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,p:j,e})}};
    if(prefix&~effects)return bad("watermark skipped unapplied event");
    if(ack&~effects)return bad("publisher acknowledged unapplied effect");
    if(pruned&~ack)return bad("publisher pruned unacknowledged event");
    if(effects&~(dedup|prefix))return bad("applied event lost durable replay protection");
    if(published!==full)add("publish next",[[0,published|((published+1)&~published)]]);
    if(pending)add("subscriber crash loses ack",[[4,0]]);
    if(bug==="forget_watermark"&&watermark)add("restart resets watermark",[[3,0]]);
    for(let i=0;i<n;i++){
      const bit=1<<i;
      // Delivery still possible after prune; network can hold old copy forever.
      if(published&bit){
        const replay=(dedup&bit)||(prefix&bit);
        if(!replay){
          if(effects&bit)return bad("duplicate effect","deliver "+(i+1));
          add("atomic effect+dedup",[[1,effects|bit],[2,dedup|bit],[4,pending|bit]]);
        }else add("replay no effect",[[4,pending|bit]]);
        if(bug==="early_ack"&&!(effects&bit))add("forged early ack",[[4,pending|bit]]);
      }
      if(pending&bit)add("persist publisher ack",[[4,pending&~bit],[5,ack|bit]]);
      if(!(pruned&bit)&&((ack&bit)||bug==="early_prune"&&(published&bit)))add("prune publisher",[[6,pruned|bit]]);
      if((dedup&bit)&&((prefix&bit)||bug==="delete_early"))add("compact subscriber row",[[2,dedup&~bit]]);
    }
    if(watermark<n&&((dedup&(1<<watermark))||bug==="skip_gap"&&dedup))add("advance contiguous watermark",[[3,watermark+1]]);
  }
  if(bug!=="none")throw Error("undetected "+bug);
  for(const e of ["publish next","atomic effect+dedup","replay no effect","subscriber crash loses ack","persist publisher ack","prune publisher","compact subscriber row","advance contiguous watermark"])if(!cover[e])throw Error("vacuous "+e);
  return {n,states:q.length,edges,cover};
}
function run(){const out=[];for(const n of [2,3])for(const b of ["none","early_ack","early_prune","delete_early","skip_gap","forget_watermark"])out.push(explore(n,b));return out;}
console.log(JSON.stringify(run(),null,2));
