// Bounded reference model only: one slot, one outstanding prepared operation, arbitrary sequences of atomic peer operations.
// Epoch saturation disables optimistic commits and new admissions; serialized drain is assumed.
// No hardware CAS, weak-memory, authentication, production runtime or liveness proof.
// Run: node formal/prepared-pin-commit-refinement.mjs
function verifyPreparedCommit() {
  const V=7,G=2,R=2;
  const initial={v:0,g:0,p:0,next:0,mask:0,closed:false,pending:null};
  const key=JSON.stringify;
  const core=s=>({v:s.v,g:s.g,p:s.p,next:s.next,mask:s.mask,closed:s.closed});
  const same=(a,b)=>key(a)===key(b);
  const live=s=>s.p===1||s.p===2;
  const ops=[{op:"allocate"},{op:"pin"},{op:"retire"},{op:"reclaim"},{op:"close"}];
  for(let g=0;g<=G;g++)for(let id=0;id<R;id++)ops.push({op:"release",g,id});
  const acts=[...ops.map(a=>({kind:"direct",a})),...ops.filter(a=>a.op==="pin"||a.op==="release").map(a=>({kind:"prepare",a})),{kind:"commit"},{kind:"cancel"}];
  function legal(s,a) {
    switch(a.op){
      case "allocate":return s.p===0&&s.g<G&&!s.closed&&s.v<V;
      case "pin":return s.p===1&&!s.closed&&s.next<R&&s.v<V;
      case "retire":return s.p===1;
      case "reclaim":return s.p===2&&s.mask===0;
      case "close":return !s.closed;
      case "release":return live(s)&&a.g===s.g&&a.id>=0&&a.id<R&&(s.mask&(1<<a.id))!==0;
    }
  }
  function apply(s,a,mut) {
    const t=core(s);
    if(!legal(s,a))return t;
    switch(a.op){
      case "allocate":Object.assign(t,{p:1,g:s.g+1,next:0,mask:0});break;
      case "pin":t.mask|=1<<s.next;t.next++;break;
      case "retire":t.p=2;break;
      case "release":t.mask&=~(1<<a.id);break;
      case "reclaim":t.p=s.g===G?3:0;break;
      case "close":t.closed=true;break;
    }
    t.v=mut==="wrap"?(s.v+1)%(V+1):mut==="no_bump"&&a.op==="release"?s.v:Math.min(V,s.v+1);
    return t;
  }
  function step(s,e,mut) {
    const t={...s};
    if(e.kind==="direct")return {...apply(s,e.a,mut),pending:s.pending};
    if(e.kind==="prepare"&&s.pending===null&&legal(s,e.a)){
      t.pending={a:e.a,at:s.v,snapshot:core(s),candidate:apply(s,e.a,mut)};
    }
    if(e.kind==="cancel")t.pending=null;
    if(e.kind==="commit"&&s.pending){
      const q=s.pending;
      const versionOK=mut==="no_compare"||q.at===s.v;
      const nonsaturated=mut==="saturated_commit"||s.v<V;
      t.pending=null;
      if(versionOK&&nonsaturated)return {...q.candidate,pending:null};
    }
    return t;
  }
  function check(s,e,t) {
    if(t.v<s.v||t.v>V||t.g<s.g||t.g>G)return "monotonic-epoch";
    if(t.next<0||t.next>R||t.mask<0||t.mask>=(1<<t.next))return "receipt-support";
    if(!live(t)&&t.mask!==0)return "no-pins-after-reclaim";
    if(s.closed&&!t.closed)return "closed-sticky";
    if(s.p===3&&t.p!==3)return "generation-exhaustion";
    if(e.kind==="direct"){
      if(!same(core(t),apply(s,e.a,null))||!same(s.pending,t.pending))return "direct-reference";
    }else if(e.kind==="commit"&&s.pending){
      const q=s.pending;
      const eligible=q.at===s.v&&s.v<V;
      if(eligible&&!same(q.snapshot,core(s)))return "epoch-authentication";
      const expected=eligible?apply(s,q.a,null):core(s);
      if(!same(core(t),expected)||t.pending!==null)return "commit-refinement";
    }else if(!same(core(s),core(t)))return "prepare-cancel-frame";
    return null;
  }
  function walk(mut) {
    const seen=new Set([key(initial)]),q=[{s:initial,trace:[]}],w=new Set();let transitions=0;
    for(let i=0;i<q.length;i++){
      const {s,trace}=q[i];
      for(const e of acts){
        const t=step(s,e,mut);transitions++;
        const bad=check(s,e,t);
        if(bad)return {states:seen.size,transitions,bad,trace:[...trace,e]};
        if(e.kind==="commit"&&s.pending){
          if(s.pending.at===s.v&&s.v<V&&!same(core(s),core(t)))w.add("fresh-commit");
          if(s.pending.at!==s.v&&same(core(s),core(t)))w.add("stale-denial");
          if(s.v===V&&s.pending.at===V&&same(core(s),core(t)))w.add("saturated-equality-denial");
          if(s.pending.a.op==="release"&&s.pending.at!==s.v&&s.g!==s.pending.snapshot.g)w.add("cross-generation-denial");
        }
        if(e.kind==="direct"&&e.a.op==="release"&&s.v===V&&s.mask!==t.mask)w.add("saturated-release");
        if(e.kind==="direct"&&e.a.op==="reclaim"&&s.v===V&&s.p!==t.p)w.add("saturated-reclaim");
        if(e.kind==="direct"&&e.a.op==="pin"&&s.v===V&&same(core(s),core(t))&&s.p===1&&!s.closed&&s.next<R)w.add("saturated-pin-denial");
        const k=key(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,e]});}
      }
    }
    return {states:seen.size,transitions,witnesses:[...w].sort()};
  }
  const baseline=walk(null);
  const expected=["fresh-commit","stale-denial","saturated-equality-denial","cross-generation-denial","saturated-release","saturated-reclaim","saturated-pin-denial"];
  if(baseline.bad||expected.some(x=>!baseline.witnesses.includes(x)))throw Error("baseline failure "+JSON.stringify(baseline));
  const detected=["no_compare","wrap","no_bump","saturated_commit"].map(name=>({name,...walk(name)}));
  if(detected.some(x=>!x.bad))throw Error("mutation survived "+JSON.stringify(detected));
  return {baseline,detected};
}
console.log(JSON.stringify(verifyPreparedCommit(),null,2));
