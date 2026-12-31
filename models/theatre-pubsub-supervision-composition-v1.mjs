// Bounded sequential reference model, NOT a runtime or proof of implementation.
// No concurrency memory model, remote transport, timing, payloads, or guest execution.
function check_model(fault = "") {
  // Bounds: two subscribers, two incarnations, capacity one, two sequence values,
  // one restart per child. A fixed authorized publisher is outside the model.
  const initial = {seq:0,actors:[0,1].map(()=>({gen:1,live:true,member:false,sub:0,q:[],control:0}))};
  const copy = s=>JSON.parse(JSON.stringify(s));
  const key = s=>JSON.stringify(s);
  const fail = (why,s,op,n)=>{throw new Error(why+" "+JSON.stringify({s,op,n}));};
  function next(s,op) {
    const n=copy(s), a=n.actors[op.i];
    switch(op.kind) {
      case "join": if(a.live){a.member=true;if(fault==="implicit_subscription")a.sub=a.gen;} break;
      case "subscribe": if(a.live&&a.member&&a.sub===0)a.sub=a.gen; break;
      case "leave": if(a.live){a.member=false;a.sub=0;a.q=[];} break;
      case "unsubscribe": if(a.sub===op.gen || (fault==="stale_cancel"&&a.sub!==0)){a.sub=0;a.q=[];} break;
      case "read": if(a.live&&a.sub===op.gen&&a.q.length)a.q.shift(); break;
      case "panic": if(a.live){a.live=false;a.member=false;a.sub=0;if(fault!=="retained_queue")a.q=[];a.control=fault==="lost_control"?0:1;} break;
      case "control": if(a.control===1)a.control=2; break;
      case "restart": if(!a.live&&a.gen===1&&(a.control===2||fault==="early_restart")){a.gen++;a.live=true;a.control=0;} break;
      case "publish": {
        const targets=n.actors.filter(x=>x.live&&x.member&&x.sub===x.gen);
        if(n.seq===2||!targets.length)break;
        if(targets.some(x=>x.q.length===1)){
          if(fault==="partial_fanout"){n.seq++;for(const t of targets)if(t.q.length===0)t.q.push(n.seq);}
          break;
        }
        n.seq++;for(const t of targets)t.q.push(n.seq);break;
      }
    }
    return n;
  }
  function verify(s,op,n) {
    for(const a of n.actors){
      if(a.sub!==0&&(!a.live||!a.member||a.sub!==a.gen))fail("invalid subscription",s,op,n);
      if(a.q.length>1||a.q.some(v=>v<1||v>n.seq)||(!a.sub&&a.q.length))fail("invalid queue ownership or capacity",s,op,n);
      if(a.live?a.control!==0:![1,2].includes(a.control))fail("lost or spurious CONTROL",s,op,n);
    }
    if(op.kind==="publish"){
      const targets=s.actors.map((a,i)=>({a,i})).filter(({a})=>a.live&&a.member&&a.sub===a.gen);
      const ok=s.seq<2&&targets.length>0&&targets.every(({a})=>a.q.length===0);
      if(!ok&&key(s)!==key(n))fail("rejected publication mutated state",s,op,n);
      if(ok&&(n.seq!==s.seq+1||targets.some(({i})=>n.actors[i].q[0]!==n.seq)))fail("missing atomic publication",s,op,n);
      if(ok&&s.actors.some((a,i)=>!targets.some(t=>t.i===i)&&key(a)!==key(n.actors[i])))fail("delivery to non-subscriber",s,op,n);
      return;
    }
    const a=s.actors[op.i], b=n.actors[op.i];
    if(n.seq!==s.seq||key(s.actors[1-op.i])!==key(n.actors[1-op.i]))fail("unrelated state mutated",s,op,n);
    if(op.kind==="join"&&a.sub!==b.sub)fail("membership implicitly subscribed",s,op,n);
    if((op.kind==="unsubscribe"||op.kind==="read")&&a.sub!==op.gen&&key(a)!==key(b))fail("stale handle mutated replacement",s,op,n);
    if(op.kind==="panic"&&a.live&&(b.live||b.member||b.sub||b.q.length||b.control!==1))fail("panic failed retirement and CONTROL",s,op,n);
    if(op.kind==="control"&&a.control===1&&b.control!==2)fail("CONTROL not delivered",s,op,n);
    if(op.kind==="restart"&&a.gen!==b.gen&&(!(!a.live&&a.control===2&&a.gen===1)||!b.live||b.member||b.sub||b.q.length||b.control))fail("restart before receipt or with stale authority",s,op,n);
  }
  const ops=[{kind:"publish"}];
  for(let i=0;i<2;i++){
    for(const kind of ["join","subscribe","leave","panic","control","restart"])ops.push({kind,i});
    for(const kind of ["unsubscribe","read"])for(let gen=1;gen<=2;gen++)ops.push({kind,i,gen});
  }
  const states=[initial], seen=new Set([key(initial)]), coverage=new Set();
  let transitions=0;
  for(let j=0;j<states.length;j++){
    const s=states[j];
    for(const op of ops){
      const n=next(s,op);verify(s,op,n);transitions++;
      if(op.kind==="publish"){
        const ts=s.actors.filter(a=>a.sub);
        if(ts.length===2&&n.seq>s.seq)coverage.add("two_way_fanout");
        if(s.seq<2&&ts.length===2&&ts.some(a=>a.q.length)&&ts.some(a=>!a.q.length))coverage.add("one_full_one_empty_reject");
      }else{
        const a=s.actors[op.i],b=n.actors[op.i];
        if(op.kind==="panic"&&a.q.length&&b.control===1)coverage.add("panic_with_full_data");
        if(op.kind==="control"&&a.control===1&&s.actors[1-op.i].q.length)coverage.add("control_with_peer_data_full");
        if(op.kind==="restart"&&b.gen>a.gen)coverage.add("observed_restart");
        if(op.kind==="unsubscribe"&&a.gen===2&&a.sub===2&&op.gen===1)coverage.add("stale_unsubscribe");
        if(op.kind==="join"&&a.live&&!a.member&&!b.sub)coverage.add("membership_only");
      }
      const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n);}
    }
  }
  if(coverage.size!==7)throw new Error("missing coverage "+JSON.stringify([...coverage]));
  return {states:states.length,transitions,coverage:[...coverage].sort()};
}
function run(){
  const result=check_model(), mutations={};
  for(const fault of ["implicit_subscription","stale_cancel","retained_queue","lost_control","early_restart","partial_fanout"]){
    let caught=false;
    try{check_model(fault);}catch(e){if(!String(e.message).startsWith("missing coverage")){caught=true;mutations[fault]=e.message.split(" {")[0];}else throw e;}
    if(!caught)throw new Error("undetected mutation "+fault);
  }
  return { ...result, mutations, evidence:"BOUNDED_HOST_MODEL_ONLY; compiled guests NOT_EXECUTED" };
}
console.log(JSON.stringify(run(),null,2));
