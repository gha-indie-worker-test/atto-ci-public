// Speak Now (arXiv:2602.24054) / Proof of Delivery (doi:10.1007/978-3-032-28358-0_10) inspired model.
// Independent bounded asynchronous complement to the synchronous projection pilot.
// Two clients, one server, one outstanding request per client per incarnation; FIFO request mailbox, separate reply cells.
// Restart atomically discards abstract outstanding messages; no actual supervisor, scheduler, ownership implementation or fairness theorem.
// Run: node scripts/research-async-mailbox-protocol-v1.mjs
function mailboxModel(){
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const initial=(g=0)=>({g,phase:[0,0],q:[],reply:[null,null],settled:[0,0]});
  const copy=s=>JSON.parse(JSON.stringify(s));
  const events=[{kind:"restart"}];
  for(let client=0;client<2;client++)for(let gen=0;gen<2;gen++)
    for(const kind of ["send","receive","publish","settle"])events.push({kind,client,gen});
  function step(s,e,cap,mutation){
    const n=copy(s);
    if(e.kind==="restart"){
      if(s.g!==0)return null;
      return mutation==="retain-old-queue"?{...initial(1),q:n.q}:initial(1);
    }
    const {client:i,gen:g,kind}=e;
    if(g!==s.g&&!(mutation==="accept-stale"&&kind==="send"))return null;
    switch(kind){
      case "send":
        if(s.phase[i]!==0||s.q.length===cap)return null;
        n.phase[i]=1;n.q.push({i,g});break;
      case "receive":
        if(s.phase[i]!==1||s.q[0]?.i!==i||s.q[0]?.g!==g)return null;
        n.q.shift();n.phase[i]=2;break;
      case "publish":
        if(s.phase[i]!==2)return null;
        n.phase[i]=3;n.reply[i]={i:mutation==="wrong-reply"?1-i:i,g};break;
      case "settle":
        if(s.phase[i]!==3&&!(mutation==="double-settle"&&s.phase[i]===4))return null;
        n.phase[i]=4;n.reply[i]=null;n.settled[i]++;break;
      default:throw Error("invalid event");
    }
    return n;
  }
  function valid(s,cap){
    if(s.q.length>cap||s.q.some(m=>m.g!==s.g||![0,1].includes(m.i)))return false;
    return [0,1].every(i=>{
      const p=s.phase[i],r=s.reply[i],q=s.q.filter(m=>m.i===i).length;
      return p>=0&&p<=4&&q===(p===1?1:0)&&
        (p===3?(r?.i===i&&r.g===s.g):r===null)&&s.settled[i]===(p===4?1:0);
    });
  }
  function explore(cap,mutation="none"){
    const start=initial(), work=[{s:start,path:[]}], seen=new Set([JSON.stringify(start)]);
    let edges=0,denied=0,staleDenied=0,fullDenied=0,bothDone=false,restartPending=false,concurrent=false;
    for(let k=0;k<work.length;k++){
      const {s,path}=work[k];
      bothDone ||= s.phase.every(p=>p===4);
      concurrent ||= s.phase.every(p=>p>0&&p<4);
      let progress=0;
      for(const e of events){
        const n=step(s,e,cap,mutation);
        if(n===null){denied++;if(e.gen!==undefined&&e.gen!==s.g)staleDenied++;if(e.kind==="send"&&e.gen===s.g&&s.phase[e.client]===0&&s.q.length===cap)fullDenied++;continue;}
        edges++;if(e.kind!=="restart")progress++;
        if(e.kind==="restart"&&s.phase.some(p=>p>0&&p<4))restartPending=true;
        if(!valid(n,cap))return {counterexample:[...path,e]};
        const key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);work.push({s:n,path:[...path,e]});}
      }
      assert(progress>0||s.phase.every(p=>p===4),"nonterminal state has no enabled progress");
    }
    assert(bothDone&&restartPending&&concurrent&&staleDenied>0,"vacuous exploration");
    if(cap===1)assert(fullDenied>0,"backpressure not exercised");
    return {capacity:cap,states:seen.size,edges,denied,staleDenied,fullDenied};
  }
  const positive=[explore(1),explore(2)];
  const negative={};
  for(const mutant of ["retain-old-queue","accept-stale","wrong-reply","double-settle"]){
    const r=explore(2,mutant);assert(r.counterexample?.length,"undetected mutant "+mutant);negative[mutant]=r.counterexample;
  }
  return {positive,negative,scope:"two clients, one request each per generation, FIFO, at most one restart; abstract model only"};
}
console.log(JSON.stringify(mailboxModel(), null, 2));
