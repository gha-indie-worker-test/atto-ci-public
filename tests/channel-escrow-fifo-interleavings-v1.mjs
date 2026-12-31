// HOST_ONLY; no compiled guest evidence.
function checkInterleavings(){
  // Finite two-phase admission reference, not a production atomicity or liveness proof.
  const key=JSON.stringify, eq=(a,b)=>key(a)===key(b);
  const phases=["source","prepared","pending","queued","received","rejected","recovered","disposed"];
  const events=[{op:"close"},{op:"read"},...Array.from({length:3},(_,i)=>["prepare","register","probe","finish","cancel","recover","dispose"].map(op=>({op,i}))).flat()];
  function abstract(s,e,cap){
    const n={closed:s.closed,q:[...s.q],p:[...s.p],probes:[...s.probes]};
    const i=e.i,p=s.p[i],out=status=>({status,state:n});
    if(e.op==="close"){n.closed=true;n.p=n.p.map(x=>x==="pending"?"rejected":x);return out("closed");}
    if(e.op==="read"){
      if(!n.q.length)return out(n.closed?"eof":"empty");
      const id=n.q.shift();n.p[id]="received";return {status:"some",id,state:n};
    }
    if(e.op==="prepare"&&p==="source"){n.p[i]="prepared";return out("prepared");}
    if(e.op==="register"&&p==="prepared"){n.p[i]=n.closed?"rejected":"pending";return out(n.closed?"closed":"registered");}
    if(e.op==="probe"&&p==="pending"&&!s.probes[i]){n.probes[i]=true;return out("probed");}
    if(e.op==="finish"&&s.probes[i]){
      n.probes[i]=false;
      if(p!=="pending")return out("stale");
      if(n.q.length===cap)return out("full");
      n.q.push(i);n.p[i]="queued";return out("committed");
    }
    if(e.op==="cancel"&&p==="pending"){n.p[i]="rejected";return out("cancelled");}
    if(e.op==="recover"&&p==="rejected"){n.p[i]="recovered";return out("recovered");}
    if(e.op==="dispose"&&p==="rejected"){n.p[i]="disposed";return out("disposed");}
    return out("invalid");
  }
  function concrete(s,e,cap,fault){
    const n={...s,ring:[...s.ring],p:[...s.p],snap:[...s.snap],destruction:[...s.destruction]};
    const i=e.i,p=s.p[i],out=status=>({status,state:n});
    if(e.op==="close"){
      n.closed=true;
      if(fault!=="close_loses_pending")n.p=n.p.map(x=>x==="pending"?"rejected":x);
      return out("closed");
    }
    if(e.op==="read"){
      if(!n.count||fault==="early_eof"&&n.closed)return out(n.closed?"eof":"empty");
      const pos=fault==="lifo"?(n.tail+cap-1)%cap:n.head;
      const id=n.ring[pos];n.ring[pos]=-1;n.head=(n.head+1)%cap;n.count--;n.p[id]="received";
      return {status:"some",id,state:n};
    }
    if(e.op==="prepare"&&p==="source"){n.p[i]="prepared";return out("prepared");}
    if(e.op==="register"&&p==="prepared"){n.p[i]=n.closed?"rejected":"pending";return out(n.closed?"closed":"registered");}
    if(e.op==="probe"&&p==="pending"&&s.snap[i]===null){n.snap[i]=s.count<cap;return out("probed");}
    if(e.op==="finish"&&s.snap[i]!==null){
      const ready=s.snap[i];n.snap[i]=null;
      if(p!=="pending"&&!(fault==="stale_commit"&&ready))return out("stale");
      if(fault==="snapshot_full"?!ready:n.count===cap)return out("full");
      n.ring[n.tail]=i;n.tail=(n.tail+1)%cap;n.count++;n.p[i]="queued";return out("committed");
    }
    if(e.op==="cancel"&&(p==="pending"||fault==="rollback_commit"&&p==="queued")){n.p[i]="rejected";return out("cancelled");}
    if(e.op==="recover"&&p==="rejected"){n.p[i]="recovered";return out("recovered");}
    if(e.op==="dispose"&&(p==="rejected"||fault==="double_dispose"&&p==="disposed")){n.p[i]="disposed";n.destruction[i]++;return out("disposed");}
    return out("invalid");
  }
  function project(s,cap){
    if(s.count<0||s.count>cap||s.tail!==(s.head+s.count)%cap||s.p.some(p=>!phases.includes(p)))return null;
    const q=Array.from({length:s.count},(_,j)=>s.ring[(s.head+j)%cap]);
    if(new Set(q).size!==q.length||q.some(i=>s.p[i]!=="queued")||s.p.some((p,i)=>(p==="queued")!==q.includes(i)))return null;
    if(s.ring.filter(i=>i!==-1).length!==s.count||s.p.some((p,i)=>s.destruction[i]!==Number(p==="disposed")))return null;
    if(s.closed&&s.p.includes("pending"))return null;
    return {closed:s.closed,q,p:s.p,probes:s.snap.map(x=>x!==null)};
  }
  function explore(cap,fault=""){
    const initial={closed:false,ring:Array(cap).fill(-1),head:0,tail:0,count:0,p:Array(3).fill("source"),snap:Array(3).fill(null),destruction:Array(3).fill(0)};
    const todo=[{s:initial,parent:-1,event:null}],seen=new Set([key(initial)]);let transitions=0;const outcomes=new Set();
    for(let j=0;j<todo.length;j++){
      const s=todo[j].s,abs=project(s,cap);
      for(const e of events){
        const a=abstract(abs,e,cap),b=concrete(s,e,cap,fault),p=project(b.state,cap);transitions++;
        outcomes.add(e.op+":"+b.status);
        if(!p||a.status!==b.status||a.id!==b.id||!eq(a.state,p)){
          const trace=[e];for(let k=j;todo[k].parent>=0;k=todo[k].parent)trace.push(todo[k].event);
          return {violation:true,transitions,trace:trace.reverse()};
        }
        const k=key(b.state);if(!seen.has(k)){seen.add(k);todo.push({s:b.state,parent:j,event:e});}
      }
    }
    const required=["finish:committed","finish:full","finish:stale","cancel:cancelled","recover:recovered","dispose:disposed","read:some","read:eof","read:empty","register:closed"];
    if(required.some(x=>!outcomes.has(x)))throw Error("missing modeled outcome");
    return {violation:false,states:todo.length,transitions,outcomes:[...outcomes].sort()};
  }
  const normal=[1,2].map(capacity=>({capacity,...explore(capacity)}));
  if(normal.some(x=>x.violation))throw Error("safe reference does not refine FIFO");
  const mutants=["close_loses_pending","early_eof","lifo","stale_commit","snapshot_full","rollback_commit","double_dispose"].map(fault=>({fault,...explore(2,fault)}));
  if(mutants.some(x=>!x.violation))throw Error("negative control missed");
  return {normal,mutants,scope:"HOST_ONLY: three one-shot unique owners, two-phase probes, atomic transitions, bounded capacities 1/2. No production concurrency, scheduler liveness, generation reuse or emitted-code proof."};
}
console.log(JSON.stringify(checkInterleavings(),null,2));
