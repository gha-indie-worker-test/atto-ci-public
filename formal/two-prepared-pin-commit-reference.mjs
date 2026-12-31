// Two independently prepared requests, one continuation slot, bounded epochs.
// Atomic transitions and authentic receipt inputs are assumptions, not runtime proof.
// Run: node formal/two-prepared-pin-commit-reference.mjs
function verify() {
  const MAX=6, GEN=2, IDS=2;
  const start={epoch:0,g:0,phase:0,issued:0,mask:0,closed:false};
  const key=JSON.stringify, equal=(a,b)=>key(a)===key(b);
  const ops=[{op:"alloc"},{op:"pin"},{op:"retire"},{op:"reclaim"},{op:"close"}];
  for(let g=1;g<=GEN;g++)for(let id=0;id<IDS;id++)ops.push({op:"release",g,id});
  const actions=ops.map(a=>({kind:"direct",a}));
  for(let i=0;i<2;i++){
    for(const a of ops.filter(x=>x.op==="pin"||x.op==="release"))actions.push({kind:"prepare",i,a});
    actions.push({kind:"commit",i},{kind:"cancel",i});
  }
  // Set-based sequential specification, independent of candidate bit updates.
  function reference(s,a) {
    const live=new Set(Array.from({length:IDS},(_,i)=>i).filter(i=>s.mask&(1<<i)));
    let t={...s},ok=false;
    if(a.op==="alloc"&&s.phase===0&&s.g<GEN&&!s.closed&&s.epoch<MAX){
      t.g++;t.phase=1;t.issued=0;live.clear();ok=true;
    }else if(a.op==="pin"&&s.phase===1&&!s.closed&&s.issued<IDS&&s.epoch<MAX){
      live.add(s.issued);t.issued++;ok=true;
    }else if(a.op==="release"&&(s.phase===1||s.phase===2)&&a.g===s.g){
      ok=live.delete(a.id);
    }else if(a.op==="retire"&&s.phase===1){t.phase=2;ok=true;}
    else if(a.op==="reclaim"&&s.phase===2&&!live.size){t.phase=s.g===GEN?3:0;ok=true;}
    else if(a.op==="close"&&!s.closed){t.closed=true;ok=true;}
    if(ok){t.mask=[...live].reduce((m,id)=>m+(1<<id),0);t.epoch=Math.min(MAX,s.epoch+1);}
    return {t,ok};
  }
  function candidate(s,a,mut) {
    const t={...s};
    switch(a.op){
      case "alloc":if(s.phase!==0||s.closed||s.g===GEN||s.epoch===MAX)return {t,ok:false};
        Object.assign(t,{g:s.g+1,phase:1,issued:0,mask:0});break;
      case "pin":if(s.phase!==1||s.closed||s.issued===IDS||s.epoch===MAX)return {t,ok:false};
        t.mask|=1<<s.issued;t.issued++;break;
      case "release":if((s.phase!==1&&s.phase!==2)||s.g!==a.g||!(s.mask&(1<<a.id)))return {t,ok:false};
        t.mask&=~(1<<a.id);break;
      case "retire":if(s.phase!==1)return {t,ok:false};t.phase=2;break;
      case "reclaim":if(s.phase!==2||(s.mask&&mut!=="early_reclaim"))return {t,ok:false};t.phase=s.g===GEN?3:0;break;
      case "close":if(s.closed)return {t,ok:false};t.closed=true;break;
    }
    t.epoch=mut==="wrap"?(s.epoch+1)%(MAX+1):mut==="unbumped_release"&&a.op==="release"?s.epoch:Math.min(MAX,s.epoch+1);
    return {t,ok:true};
  }
  function step(s,e,mut) {
    const q=s.q.slice();let c=s.c,ok=false;
    if(e.kind==="direct")({t:c,ok}=candidate(c,e.a,mut));
    else if(e.kind==="prepare"&&!q[e.i]){
      const r=candidate(c,e.a,mut);
      if(r.ok){q[e.i]={a:e.a,at:c.epoch,next:r.t};ok=true;}
    }else if(e.kind==="cancel"&&q[e.i]){q[e.i]=null;ok=true;}
    else if(e.kind==="commit"&&q[e.i]){
      const p=q[e.i];q[e.i]=null;
      if((mut==="stale_commit"||p.at===c.epoch)&&(mut==="saturated_commit"||c.epoch<MAX)){
        c=p.next;ok=true;
        if(mut==="consume_peer")q[1-e.i]=null;
      }
    }
    return {c,q,ok};
  }
  function check(s,e,t) {
    const c=t.c;
    if(c.epoch<s.c.epoch||c.epoch>MAX||c.g<s.c.g||c.g>GEN)return "monotonicity";
    if(c.issued<0||c.issued>IDS||c.mask<0||c.mask>=(1<<c.issued)||((c.phase===0||c.phase===3)&&c.mask))return "receipt-invariant";
    if(s.c.closed&&!c.closed)return "sticky-close";
    const q=s.q.slice();let expect=s.c,ok=false;
    if(e.kind==="direct")({t:expect,ok}=reference(s.c,e.a));
    else if(e.kind==="prepare"&&!q[e.i]){
      const r=reference(s.c,e.a);
      if(r.ok){q[e.i]={a:e.a,at:s.c.epoch,next:r.t};ok=true;}
    }else if(e.kind==="cancel"&&q[e.i]){q[e.i]=null;ok=true;}
    else if(e.kind==="commit"&&q[e.i]){
      const p=q[e.i];q[e.i]=null;
      if(p.at===s.c.epoch&&s.c.epoch<MAX){
        const r=reference(s.c,p.a);
        if(!r.ok||!equal(p.next,r.t))return "prepared-snapshot-invalid";
        expect=r.t;ok=true;
      }
    }
    if(!equal(expect,c)||ok!==t.ok)return "sequential-refinement";
    if(!equal(q,t.q))return "request-frame";
    return null;
  }
  function walk(mut=""){
    const initial={c:start,q:[null,null]},seen=new Set([key(initial)]),nodes=[{s:initial,trace:[]}],w=new Set();let transitions=0;
    for(let i=0;i<nodes.length;i++){
      const {s,trace}=nodes[i];
      for(const e of actions){
        const t=step(s,e,mut);transitions++;
        const bad=check(s,e,t);
        if(bad)return {states:seen.size,transitions,bad,trace:[...trace,e]};
        if(s.q[0]&&s.q[1]&&s.q[0].at===s.q[1].at)w.add("two-same-epoch");
        if(e.kind==="commit"&&s.q[e.i]&&s.q[1-e.i]&&t.ok&&t.q[1-e.i].at<t.c.epoch)w.add("winner-invalidates-peer");
        if(e.kind==="commit"&&s.q[e.i]&&s.q[e.i].at!==s.c.epoch&&!t.ok)w.add("stale-denial");
        if(e.kind==="commit"&&s.q[e.i]&&s.c.epoch===MAX&&s.q[e.i].at===MAX&&!t.ok)w.add("saturated-equality-denial");
        if(e.kind==="direct"&&e.a.op==="release"&&s.c.epoch===MAX&&t.ok)w.add("saturated-drain");
        if(e.kind==="cancel"&&s.q[e.i]&&s.q[1-e.i]&&t.ok)w.add("cancel-isolation");
        const next={c:t.c,q:t.q},k=key(next);
        if(!seen.has(k)){seen.add(k);nodes.push({s:next,trace:[...trace,e]});}
      }
    }
    return {states:seen.size,transitions,witnesses:[...w].sort()};
  }
  const baseline=walk();
  const expected=["two-same-epoch","winner-invalidates-peer","stale-denial","saturated-equality-denial","saturated-drain","cancel-isolation"];
  if(baseline.bad||expected.some(w=>!baseline.witnesses.includes(w)))throw Error(JSON.stringify(baseline));
  const mutants=["stale_commit","wrap","unbumped_release","saturated_commit","consume_peer","early_reclaim"].map(name=>({name,...walk(name)}));
  if(mutants.some(x=>!x.bad))throw Error("mutation survived "+JSON.stringify(mutants));
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
