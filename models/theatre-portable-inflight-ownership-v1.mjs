// Candidate portable reference; logical settlement and retirement only, not physical reclamation or production proof.
function explore(fault=""){
  // Candidate portable contract: per-recipient outstanding capacity includes
  // queued AND in-flight attempts. Two unique publisher-owned payload offers,
  // two subscribers, two subscription incarnations, at most one slot each.
  const initial={seq:0,offers:[{owned:true,seq:0,refs:0},{owned:true,seq:0,refs:0}],subs:[{epoch:1,active:true,slot:null},{epoch:1,active:true,slot:null}]};
  const key=s=>JSON.stringify(s),copy=s=>JSON.parse(key(s));
  const ops=[{kind:"publish",p:0},{kind:"publish",p:1}];
  for(let i=0;i<2;i++){
    for(const kind of ["retire","rejoin","begin"])ops.push({kind,i});
    for(let e=1;e<=2;e++)for(let p=0;p<2;p++)ops.push({kind:"settle",i,e,p});
  }
  function step(s,o){
    const n=copy(s);
    if(o.kind==="publish"){
      const offer=n.offers[o.p];if(!offer.owned)return n;
      const active=n.subs.filter(a=>a.active);
      const full=active.some(a=>a.slot&&(fault!=="ignore_inflight"||a.slot.phase==="queued"));
      if(full){
        if(fault==="lose_rejected_owner")offer.owned=false;
        if(fault==="reject_sequence")n.seq++;
        if(fault==="partial_admission"){
          const empty=active.find(a=>!a.slot);
          if(empty){empty.slot={p:o.p,phase:"queued"};offer.refs++;}
        }
        return n;
      }
      offer.owned=false;offer.seq=++n.seq;
      for(const a of active){
        a.slot={p:o.p,phase:"queued"};offer.refs++;
      }
      return n;
    }
    const a=n.subs[o.i];
    if(o.kind==="begin"&&a.active&&a.slot?.phase==="queued"){
      a.slot.phase="inflight";
      if(fault==="early_credit")n.offers[a.slot.p].refs--;
    }
    if(o.kind==="settle"&&a.active&&a.slot?.phase==="inflight"&&
      (a.epoch===o.e&&a.slot.p===o.p||fault==="stale_settle")){
      n.offers[a.slot.p].refs--;a.slot=null;
    }
    if(o.kind==="retire"&&a.active){
      if(a.slot&&fault!=="retire_leak")n.offers[a.slot.p].refs--;
      a.active=false;a.slot=null;
    }
    if(o.kind==="rejoin"&&!a.active&&a.epoch===1){a.active=true;a.epoch++;}
    return n;
  }
  function verify(s,o,n){
    const assert=(ok,msg)=>{if(!ok)throw Error(msg+" "+JSON.stringify({s,o,n}));};
    assert(n.seq===n.offers.filter(x=>!x.owned).length,"sequence/ownership conservation");
    assert(new Set(n.offers.filter(x=>x.seq).map(x=>x.seq)).size===n.seq,"duplicate sequence");
    for(let p=0;p<2;p++){
      const a=n.offers[p],refs=n.subs.filter(x=>x.slot?.p===p).length;
      assert(a.refs===refs&&a.refs>=0,"payload reference conservation");
      assert(a.owned?a.seq===0&&a.refs===0:a.seq>0,"owner consumed or retained incorrectly");
    }
    for(const a of n.subs)assert(a.active||a.slot===null,"retired subscriber retains delivery");
    if(o.kind==="publish"){
      const admitted=s.offers[o.p].owned&&!s.subs.some(a=>a.active&&a.slot);
      if(!admitted)assert(key(s)===key(n),"rejected publication changed state");
      else {
        assert(n.seq===s.seq+1&&!n.offers[o.p].owned,"admitted publication failed ownership transfer");
        for(let i=0;i<2;i++)assert(n.subs[i].active?n.subs[i].slot?.p===o.p:n.subs[i].slot===null,"partial fanout");
      }
    }
    if(o.kind==="begin"&&s.subs[o.i].slot?.phase==="queued")assert(n.subs[o.i].slot?.phase==="inflight"&&key(s.offers)===key(n.offers),"begin prematurely freed outstanding credit");
    if(o.kind==="settle"){
      const a=s.subs[o.i],valid=a.active&&a.epoch===o.e&&a.slot?.p===o.p&&a.slot.phase==="inflight";
      if(!valid)assert(key(s)===key(n),"stale or duplicate settlement changed state");
      else assert(n.subs[o.i].slot===null&&n.offers[o.p].refs===s.offers[o.p].refs-1,"settlement did not free exactly one credit");
    }
  }
  const todo=[initial],seen=new Set([key(initial)]),w=new Set();let edges=0;
  for(let j=0;j<todo.length;j++)for(const o of ops){
    const s=todo[j],n=step(s,o);verify(s,o,n);edges++;
    if(o.kind==="publish"&&s.offers[o.p].owned&&s.subs.some(a=>a.slot?.phase==="inflight")&&key(s)===key(n))w.add("inflight_blocks_publication");
    if(o.kind==="publish"&&s.offers[o.p].owned&&s.subs.some(a=>a.slot)&&s.subs.some(a=>a.active&&!a.slot)&&key(s)===key(n))w.add("one_full_reject_all");
    if(o.kind==="publish"&&n.seq>s.seq&&s.subs.every(a=>!a.active))w.add("zero_recipients_consumes_offer");
    if(o.kind==="settle"&&s.subs[o.i].epoch!==o.e&&s.subs[o.i].slot?.phase==="inflight")w.add("stale_epoch");
    if(o.kind==="settle"&&s.subs[o.i].slot?.phase==="inflight"&&s.subs[o.i].slot.p!==o.p)w.add("wrong_ticket");
    if(o.kind==="settle"&&n.offers[o.p].refs<s.offers[o.p].refs&&n.offers[o.p].refs===0)w.add("last_reference");
    if(o.kind==="retire"&&s.subs[o.i].slot?.phase==="inflight")w.add("retire_inflight");
    if(o.kind==="publish"&&n.seq>s.seq&&s.offers[1-o.p].seq&&s.offers[1-o.p].refs===0)w.add("retry_after_settlement");
    const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
  }
  if(w.size!==8)throw Error("missing coverage "+JSON.stringify([...w]));
  return {states:todo.length,transitions:edges,witnesses:[...w].sort()};
}
function run(){
 const r=explore(),mutants={};for(const f of ["ignore_inflight","lose_rejected_owner","reject_sequence","partial_admission","early_credit","stale_settle","retire_leak"]){
 let caught=false;try{explore(f)}catch(e){if(e.message.startsWith("missing coverage"))throw e;caught=true;mutants[f]=e.message.split(" {")[0];}if(!caught)throw Error("undetected "+f);
 }return {...r,mutants,evidence:"BOUNDED_PORTABLE_OWNERSHIP_AND_LOGICAL_SETTLEMENT_ONLY"};
}
console.log(JSON.stringify(run(),null,2));
