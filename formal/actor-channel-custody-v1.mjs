// Bounded abstract safety model, NOT guest execution or implementation proof.
// Run: node formal/actor-channel-custody-v1.mjs
// Bounds: 2 one-shot copies, 2 reserved notices, 3 epochs, 2 command effects.
// No real allocator, concurrent memory ordering, network, or liveness modeled.
function verify() {
  // Finite safety abstraction: 2 distinct source objects, fresh copy IDs per ticket.
  // phase: 0 unused, 1 prepared, 2 queued, 3 receiver-owned, 4 retired.
  const assert=(b,m)=>{if(!b)throw Error(m)};
  const initial={p:[0,0],copies:[0,0],delivered:[0,0],retired:[0,0],charge:0,closed:false,sender:true,receiver:true,epoch:1,active:true,child:true,notices:0,issued:0,acked:0,effects:0};
  const clone=s=>({...s,p:[...s.p],copies:[...s.copies],delivered:[...s.delivered],retired:[...s.retired]});
  function invariant(s) {
    assert(s.charge===s.p.filter(x=>x===1||x===2).length && s.charge<=2,"staging/queue charge");
    for(let i=0;i<2;i++){
      assert(s.copies[i]===Number(s.p[i]!==0),"fresh copy allocation once");
      assert(s.delivered[i]<=1 && s.retired[i]<=1,"duplicate delivery/drop");
      assert(s.retired[i]===Number(s.p[i]===4),"retirement accounting");
      assert(s.p[i]!==3||s.delivered[i]===1,"receiver ownership");
      assert(s.p[i]!==2||s.delivered[i]===0,"queued copy already delivered");
      assert(s.p[i]!==1||(s.sender&&!s.closed&&s.receiver),"orphan preparation");
      assert(s.p[i]!==3||s.receiver,"dead receiver owner");
    }
    assert(s.notices===s.issued-s.acked && s.notices>=0 && s.notices<=2,"reserved control journal");
    assert(s.child===true,"preserved child identity");
    assert(s.epoch>=1&&s.epoch<=3,"epoch bound");
  }
  function transitions(s) {
    const out=[];
    const emit=(name,f)=>{const n=clone(s);f(n);out.push([name,n])};
    const drop=(n,i)=>{if(n.p[i]===1||n.p[i]===2)n.charge--;n.p[i]=4;n.retired[i]++};
    for(let i=0;i<2;i++){
      if(s.p[i]===0&&s.sender&&s.receiver&&!s.closed&&s.charge<2)emit("prepare",n=>{n.p[i]=1;n.copies[i]++;n.charge++});
      if(s.p[i]===1) {
        emit("commit",n=>{n.p[i]=2});
        emit("cancel",n=>drop(n,i));
      }
      if(s.p[i]===2&&s.receiver)emit("adopt",n=>{n.p[i]=3;n.delivered[i]++;n.charge--});
      if(s.p[i]===3)emit("dispose",n=>drop(n,i));
    }
    if(!s.closed)emit("close",n=>{n.closed=true;for(let i=0;i<2;i++)if(n.p[i]===1)drop(n,i)});
    if(s.sender)emit("source_death",n=>{n.sender=false;for(let i=0;i<2;i++)if(n.p[i]===1)drop(n,i)});
    if(s.receiver)emit("receiver_death",n=>{n.receiver=false;for(let i=0;i<2;i++)if(n.p[i]>=1&&n.p[i]<=3)drop(n,i)});
    if(s.active)emit("supervisor_death",n=>{n.active=false});
    if(!s.active&&s.epoch<3)emit("adopt_supervisor",n=>{n.epoch++;n.active=true});
    if(s.active&&s.epoch<3)emit("planned_handoff",n=>{n.epoch++});
    if(s.issued<2)emit("control_notice",n=>{n.issued++;n.notices++});
    if(s.active&&s.notices>0)emit("control_ack",n=>{n.acked++;n.notices--});
    if(s.effects<2)for(let e=1;e<=3;e++)emit("command_"+e,n=>{if(n.active&&e===n.epoch)n.effects++});
    return out;
  }
  function relation(s,a,n){
    if(["source_death","close"].includes(a))for(let i=0;i<2;i++)if(s.p[i]===2||s.p[i]===3)assert(n.p[i]===s.p[i],"accepted copy lost on "+a);
    if(["supervisor_death","adopt_supervisor","planned_handoff"].includes(a)){
      assert(JSON.stringify(n.p)===JSON.stringify(s.p)&&n.charge===s.charge&&n.notices===s.notices,"handover changed data/control storage");
      assert(n.epoch>=s.epoch,"epoch regression");
      if(a!=="supervisor_death")assert(n.epoch===s.epoch+1&&n.active,"handover not fenced");
    }
    if(a.startsWith("command_"))assert(n.effects-s.effects===Number(s.active&&Number(a.slice(8))===s.epoch),"stale command effect");
    if(a==="control_notice")assert(n.notices===s.notices+1&&n.charge===s.charge,"data interfered with CONTROL");
    if(a==="adopt")assert(n.copies.join()===s.copies.join(),"adoption copied or reused source");
  }
  const seen=new Set([JSON.stringify(initial)]),q=[initial],coverage=new Set();let edges=0;
  for(let cursor=0;cursor<q.length;cursor++){
    const s=q[cursor];invariant(s);
    for(const [a,n] of transitions(s)){edges++;invariant(n);relation(s,a,n);coverage.add(a);
      if(a==="control_notice"&&s.charge===2)coverage.add("control_at_data_capacity");
      if(a==="source_death"&&s.p.includes(2))coverage.add("queued_survives_source");
      if(a==="adopt_supervisor"&&s.notices>0)coverage.add("custody_notice_retained");
      const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push(n)}
    }
  }
  for(const k of ["control_at_data_capacity","queued_survives_source","custody_notice_retained","cancel","close","adopt","receiver_death","planned_handoff","command_1","command_2","command_3"])assert(coverage.has(k),"missing coverage "+k);
  // Mutation witnesses: independent properties must reject intentionally invalid transitions.
  let killed=0;
  const mutate=(f)=>{let caught=false;try{f()}catch{caught=true}assert(caught,"mutant survived");killed++};
  const queued=clone(initial);queued.p[0]=2;queued.copies[0]=1;queued.charge=1;
  mutate(()=>{const n=clone(queued);n.sender=false;n.p[0]=4;n.retired[0]=1;n.charge=0;relation(queued,"source_death",n)});
  mutate(()=>{const n=clone(initial);n.active=false;n.effects++;relation({...initial,active:false},"command_1",n)});
  mutate(()=>{const n=clone(queued);n.charge=0;invariant(n)});
  mutate(()=>{const n=clone(queued);n.epoch++;n.notices=1;relation(queued,"planned_handoff",n)});
  return {states:q.length,transitions:edges,coverage:[...coverage].sort(),mutantsRejected:killed};
}
console.log(JSON.stringify(verify(), null, 2));
