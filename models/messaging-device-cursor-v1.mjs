// Finite reference only: two immutable log entries and two independent reconnecting device cursors.
function verifyMessaging(){
  // Two durable messages, two independent device cursors, two epochs per device.
  // Bounded atomic store: no network/auth implementation, storage or liveness proof.
  const start={count:0,body:[0,0],dev:[{epoch:0,on:false,ack:0,offered:0},{epoch:0,on:false,ack:0,offered:0}]};
  const actions=[];
  for(let id=0;id<2;id++)for(let value=1;value<=2;value++)actions.push({kind:"send",id,value});
  for(let d=0;d<2;d++){
    actions.push({kind:"connect",d},{kind:"disconnect",d});
    for(let epoch=1;epoch<=2;epoch++){
      actions.push({kind:"offer",d,epoch});
      for(let seq=1;seq<=2;seq++)actions.push({kind:"ack",d,epoch,seq});
    }
  }
  actions.push({kind:"crash"},{kind:"inspect"});
  function transition(s,a,m){
    const t={count:s.count,body:s.body.slice(),dev:s.dev.map(x=>({...x}))};
    let out="deny";let v=a.d===undefined?null:t.dev[a.d],old=a.d===undefined?null:s.dev[a.d];
    switch(a.kind){
      case "send":
        if(s.body[a.id]){
          if(s.body[a.id]===a.value||m==="conflicting_retry")out="replay";
        }else if(a.id===s.count){
          t.body[a.id]=a.value;t.count++;out="append";
        }
        break;
      case "connect":
        if(!old.on&&old.epoch<2){v.epoch++;v.on=true;v.offered=v.ack;out="connect";}
        break;
      case "disconnect":
        if(old.on){v.on=false;v.offered=v.ack;out="disconnect";}
        break;
      case "offer":
        if(old.on&&a.epoch===old.epoch&&old.offered<s.count){
          v.offered=m==="skip_sequence"?s.count:old.offered+1;out="offer";
        }
        break;
      case "ack":
        if(old.on&&(a.epoch===old.epoch||m==="stale_ack")&&a.seq<=s.count){
          if(a.seq<=old.ack)out="repeat_ack";
          else if(a.seq===old.ack+1&&(a.seq<=old.offered||m==="unoffered_ack")){
            v.ack=a.seq;if(m==="cross_device")t.dev[1-a.d].ack=a.seq;out="ack";
          }
        }
        break;
      case "crash":
        for(const x of t.dev){x.on=false;x.offered=x.ack;if(m==="lose_cursor"){x.ack=0;x.offered=0;}}
        if(m==="lose_message"){t.count=0;t.body=[0,0];}
        out="crash";break;
      case "inspect":out="inspect";break;
    }
    return {t,out};
  }
  function check(s,a,t,out){
    if(t.count!==t.body.filter(Boolean).length||t.count<s.count)return "durable log prefix";
    for(let i=0;i<2;i++)if(s.body[i]&&s.body[i]!==t.body[i])return "immutable message";
    if(out==="replay"&&s.body[a.id]!==a.value)return "conflicting request identity";
    if(out==="append"&&(a.id!==s.count||t.count!==s.count+1||t.body[a.id]!==a.value))return "append order";
    if(out!=="append"&&t.count!==s.count)return "unexpected append";
    for(let d=0;d<2;d++){
      const p=s.dev[d],q=t.dev[d];
      if(q.ack<p.ack||q.ack>t.count)return "durable cursor monotonicity";
      if(q.ack!==p.ack&&!(a.kind==="ack"&&out==="ack"&&a.d===d&&a.epoch===p.epoch&&p.on&&q.ack===p.ack+1&&q.ack<=p.offered))return "ack authority or offer";
      if(q.offered<q.ack||q.offered>t.count||(!q.on&&q.offered!==q.ack))return "cursor bounds";
      if(q.epoch!==p.epoch&&!(a.kind==="connect"&&out==="connect"&&a.d===d&&q.epoch===p.epoch+1))return "epoch allocation";
    }
    if(out==="offer"&&t.dev[a.d].offered!==s.dev[a.d].offered+1)return "ordered offer";
    if(out==="repeat_ack"&&a.epoch!==s.dev[a.d].epoch)return "stale duplicate ack";
    if(out==="crash"&&t.dev.some(x=>x.on))return "crash fence";
    if(["deny","inspect","replay","repeat_ack"].includes(out)&&JSON.stringify(s)!==JSON.stringify(t))return "nonmutating outcome";
    return null;
  }
  function explore(m){
    const q=[{s:start,trace:[]}],seen=new Set([JSON.stringify(start)]);
    let edges=0;const counts={append:0,replay:0,offer:0,ack:0,repeat_ack:0,reconnect:0,reoffer:0,stale_denial:0,independent_cursor:0};
    for(let i=0;i<q.length;i++){
      const {s,trace}=q[i];
      for(const a of actions){
        const {t,out}=transition(s,a,m);edges++;
        const error=check(s,a,t,out);if(error)return {error,trace:[...trace,a]};
        if(Object.hasOwn(counts,out))counts[out]++;
        if(out==="connect"&&t.dev[a.d].epoch===2)counts.reconnect++;
        if(out==="offer"&&s.dev[a.d].epoch===2)counts.reoffer++;
        if(out==="deny"&&a.kind==="ack"&&s.dev[a.d].on&&a.epoch!==s.dev[a.d].epoch&&a.seq<=s.dev[a.d].offered)counts.stale_denial++;
        if(out==="ack"&&t.dev[0].ack!==t.dev[1].ack)counts.independent_cursor++;
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,trace:[...trace,a]});}
      }
    }
    return {states:seen.size,edges,counts};
  }
  const baseline=explore("none");
  if(baseline.error||Object.values(baseline.counts).some(n=>!n))throw Error(JSON.stringify(baseline));
  const mutants={};
  for(const m of ["conflicting_retry","skip_sequence","stale_ack","unoffered_ack","cross_device","lose_cursor","lose_message"]){
    mutants[m]=explore(m);if(!mutants[m].error)throw Error("undetected "+m);
  }
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyMessaging(),null,2));
