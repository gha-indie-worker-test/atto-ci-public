// Bounded abstract reference only: no SQLite, compiler, or guest certification.
import test from 'node:test';
import assert from 'node:assert/strict';

function runEventJournalModel() {
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const must=(c,m)=>{if(!c)throw Error(m)};
  const clone=s=>JSON.parse(JSON.stringify(s));
  const initial={epoch:1,live:0,events:[],receipts:[],outbox:[],snapshot:null};
  const replay=(events,base=0)=>events.reduce((n,e)=>n+e.delta,base);
  function invariant(s){
    must(s.epoch>=1,"epoch");
    must(s.events.every((e,i)=>e.seq===i+1),"contiguous sequence");
    must(s.live===replay(s.events),"live/replay mismatch");
    must(s.receipts.length===s.outbox.length,"receipt/outbox atomicity");
    must(new Set(s.receipts.map(r=>r.id)).size===s.receipts.length,"duplicate command");
    let head=0;
    for(let i=0;i<s.receipts.length;i++){
      const r=s.receipts[i], batch=s.events.slice(head,head+2);
      must(batch.length===2 && r.first===head+1 && r.last===head+2,"atomic batch");
      must(batch.every(e=>e.id===r.id && e.schema===r.schema && e.delta===r.delta),"receipt binds events");
      must(r.result===replay(s.events.slice(0,r.last)),"original reply");
      must(eq(s.outbox[i],{id:r.id,version:r.last}),"outbox identity");
      head+=2;
    }
    must(head===s.events.length,"orphan event");
    if(s.snapshot){
      const {version,state}=s.snapshot;
      must(version<=head && version%2===0 && state===replay(s.events.slice(0,version)),"snapshot prefix");
      must(replay(s.events.slice(version),state)===s.live,"snapshot suffix");
    }
  }
  function step(s,a,mutant=""){
    const n=clone(s);
    if(a.kind==="grant"){n.epoch++;return [n,"granted"]}
    if(a.kind==="checkpoint"){n.snapshot={version:n.events.length,state:n.live+(mutant==="badSnapshot"?1:0)};return [n,"snapshot"]}
    if(a.epoch!==s.epoch && mutant!=="stale")return [n,"stale"];
    const prior=n.receipts.find(r=>r.id===a.id);
    if(prior && mutant!=="duplicate"){
      if((prior.schema!==a.schema || prior.delta!==a.delta) && mutant!=="changed")return [n,"conflict"];
      return [n,"duplicate"];
    }
    if(a.expected!==n.events.length)return [n,"cas"];
    if(a.crash==="before") {
      if(mutant==="partial")n.events.push({seq:n.events.length+1,id:a.id,schema:a.schema,delta:a.delta});
      return [n,"crash"];
    }
    const first=n.events.length+1;
    n.events.push({seq:first,id:a.id,schema:a.schema,delta:a.delta},{seq:first+1,id:a.id,schema:a.schema,delta:a.delta});
    n.live+=2*a.delta;
    n.receipts.push({id:a.id,schema:a.schema,delta:a.delta,first,last:first+1,result:n.live});
    n.outbox.push({id:a.id,version:first+1});
    return [n,a.crash==="after"?"unknown":"committed"];
  }
  function verify(s,a,n,status){
    invariant(n);
    if(a.kind!=="append")return;
    const prior=s.receipts.find(r=>r.id===a.id);
    const expected=a.epoch!==s.epoch?"stale":prior?
      (prior.delta===a.delta&&prior.schema===a.schema?"duplicate":"conflict"):
      a.expected!==s.events.length?"cas":a.crash==="before"?"crash":a.crash==="after"?"unknown":"committed";
    must(status===expected,"admission oracle");
    if(["stale","duplicate","conflict","cas","crash"].includes(expected))
      must(eq(s,n),"rejected or duplicate operation mutated state");
    else must(n.events.length===s.events.length+2 && n.live===s.live+2*a.delta,"commit transition");
  }
  let layer=[initial],seen=new Set([JSON.stringify(initial)]),transitions=0,states=1;
  for(let depth=0;depth<5;depth++){
    const next=[];
    for(const s of layer){
      const actions=[{kind:"checkpoint"}];
      if(s.epoch<3)actions.push({kind:"grant"});
      for(const id of ["a","b"])for(const schema of [1,2])for(const delta of [-1,2])
      for(const epoch of [s.epoch,s.epoch-1])for(const expected of [s.events.length,s.events.length+1])
      for(const crash of ["before","after","none"])
        actions.push({kind:"append",id,schema,delta,epoch,expected,crash});
      for(const a of actions){
        const [n,status]=step(s,a);verify(s,a,n,status);transitions++;
        const key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);states++;next.push(n)}
      }
    }
    layer=next;
  }
  const cmd={kind:"append",id:"a",schema:1,delta:2,epoch:1,expected:0,crash:"none"};
  const [committed]=step(initial,cmd);
  const controls=[
    ["partial",initial,{...cmd,crash:"before"}],
    ["duplicate",committed,{...cmd,expected:2}],
    ["changed",committed,{...cmd,schema:2}],
    ["stale",initial,{...cmd,epoch:0}],
    ["badSnapshot",committed,{kind:"checkpoint"}]
  ];
  let detected=0;
  for(const [mutant,s,a] of controls){
    try{const [n,status]=step(s,a,mutant);verify(s,a,n,status)}catch{detected++}
  }
  must(detected===controls.length,"negative control escaped");
  return {depth:5,states,transitions,defective_models_detected:detected};
}

test('bounded event journal replay, atomicity, fencing and idempotency',()=>{
  const receipt=runEventJournalModel();
  assert.deepEqual(receipt,{"depth":5,"states":462,"transitions":35810,"defective_models_detected":5});
  console.log(JSON.stringify(receipt));
});
