// Source-free exhaustive finite-state reference; not compiler or runtime qualification.
// Three slots, three distinct non-reused identities; sequential ownership only.
function verifyOwnershipModel() {
  const N=3, EMPTY=-1;
  const initial={slots:[-1,-1,-1],created:0,drops:[0,0,0],loans:0};
  const key=s=>JSON.stringify(s);
  const bit=i=>1<<i;
  const actions=[];
  for(let i=0;i<N;i++){
    for(const k of ['fresh','drop','borrow','release','fail'])actions.push({k,i});
    for(let j=0;j<N;j++)actions.push({k:'move',i,j});
  }
  function step(s,a,mutant){
    const {k,i,j}=a, v=s.slots[i], live=v!==EMPTY, borrowed=live&&Boolean(s.loans&bit(v));
    const t={slots:s.slots.slice(),created:s.created,drops:s.drops.slice(),loans:s.loans};
    if(k==='fail'){
      if(mutant==='early_write'&&live&&!borrowed)t.slots[i]=EMPTY;
      return t;
    }
    if(k==='borrow'){if(!live||borrowed)return null;t.loans|=bit(v);return t}
    if(k==='release'){if(!borrowed)return null;t.loans&=~bit(v);return t}
    if(k==='drop'){
      if(!live||borrowed)return null;
      t.slots[i]=EMPTY;t.drops[v]+=mutant==='double_drop'?2:1;return t;
    }
    if(k==='fresh'){
      if(borrowed)return null;
      let id=0;while(id<N&&(s.created&bit(id)))id++;
      if(id===N)return null;
      if(live&&mutant!=='lost_retirement')t.drops[v]++;
      t.created|=bit(id);t.slots[i]=id;return t;
    }
    if(k==='move'){
      const w=s.slots[j];
      if(i===j||!live||((borrowed||(w!==EMPTY&&Boolean(s.loans&bit(w))))&&mutant!=='loan_bypass'))return null;
      if(w!==EMPTY&&mutant!=='lost_retirement')t.drops[w]++;
      t.slots[j]=v;
      if(mutant!=='duplicate_owner')t.slots[i]=EMPTY;
      return t;
    }
    throw Error('unknown action');
  }
  function invariant(s){
    for(let o=0;o<N;o++){
      const live=s.slots.filter(v=>v===o).length, created=Number(Boolean(s.created&bit(o)));
      if(live+s.drops[o]!==created||s.drops[o]>1)return 'conservation/exactly-once';
      if((s.loans&bit(o))&&live!==1)return 'loan requires unique live owner';
    }
    return null;
  }
  function edge(s,a,t){
    if(a.k==='fail'&&key(s)!==key(t))return 'failed RHS changed state';
    if(a.k==='move'){
      const v=s.slots[a.i],w=s.slots[a.j];
      if((s.loans&bit(v))||(w!==EMPTY&&(s.loans&bit(w))))return 'move with incompatible loan';
    }
    if((a.k==='move'||a.k==='fresh'||a.k==='drop')&&s.loans!==t.loans)return 'ownership operation changed loans';
    for(let i=0;i<N;i++)if(i!==a.i&&i!==a.j&&s.slots[i]!==t.slots[i])return 'unrelated slot changed';
    return invariant(t);
  }
  function explore(mutant){
    const q=[initial], seen=new Set([key(initial)]), parents=new Map();
    let edges=0, rejects=0, deepest=0;
    const depth=new Map([[key(initial),0]]);
    const covered=new Set();
    for(let cursor=0;cursor<q.length;cursor++){
      const s=q[cursor], sk=key(s);
      const err=invariant(s);if(err)throw Error(err);
      for(const a of actions){
        const t=step(s,a,mutant);
        if(!t){rejects++;continue}
        edges++;
        const e=edge(s,a,t);
        if(e){
          const trace=[a];let at=sk;
          while(parents.has(at)){const p=parents.get(at);trace.unshift(p.a);at=p.prev}
          return {error:e,trace,states:seen.size,edges};
        }
        if(a.k==='move'&&s.slots[a.j]!==EMPTY)covered.add('replacement');
        if(a.k==='fresh'&&s.slots[a.i]===EMPTY&&s.drops.some(n=>n===1))covered.add('reinitialization-after-retirement');
        if(a.k==='fail'&&s.slots[a.i]!==EMPTY)covered.add('failed-rhs-live-destination');
        if(a.k==='drop'&&t.slots.every(v=>v===EMPTY))covered.add('all-owners-retired');
        if(a.k==='release')covered.add('loan-release');
        const tk=key(t);
        if(!seen.has(tk)){seen.add(tk);q.push(t);parents.set(tk,{prev:sk,a});const d=depth.get(sk)+1;depth.set(tk,d);deepest=Math.max(deepest,d)}
      }
    }
    return {states:seen.size,edges,rejects,deepest,covered:[...covered].sort()};
  }
  const baseline=explore(null);
  if(baseline.error||baseline.covered.length!==5)throw Error(JSON.stringify(baseline));
  const mutants={};
  for(const m of ['early_write','double_drop','lost_retirement','loan_bypass','duplicate_owner']){
    const r=explore(m);if(!r.error)throw Error('undetected mutant '+m);mutants[m]=r;
  }
  return {baseline,mutants,scope:'three slots, three never-reused allocation identities, exclusive loans; exhaustive reachable-state closure; abstract sequential model only'};
}
console.log(JSON.stringify(verifyOwnershipModel(),null,2));
