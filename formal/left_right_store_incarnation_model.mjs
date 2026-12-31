function verifyStoreBound() {
  // Bounded SC contract, not implementation refinement.
  // Logical store indices may be reused, identities are monotone and never wrap.
  function explore(mutant="none") {
    const initial={stores:[{id:0,rev:0,value:0},{id:1,rev:0,value:0}],next:2,tokens:[null,null],replaced:false};
    const q=[{s:initial,parent:-1,op:"start"}],seen=new Set([JSON.stringify(initial)]);
    let edges=0,foreign=0,stale=0,accepted=0,replaced=0;
    for(let k=0;k<q.length;k++){
      const s=q[k].s,next=[];
      const add=(op,f,bad=null)=>{const t=JSON.parse(JSON.stringify(s));f(t);next.push({op,t,bad});};
      if(!s.replaced)add("replace slot 0",t=>{t.stores[0]={id:mutant==="reuse_identity"?0:t.next++,rev:0,value:0};t.replaced=true;});
      for(let i=0;i<2;i++)for(let j=0;j<2;j++){
        const store=s.stores[j],token=s.tokens[i];
        if(!token)add(`read ${i} ${j}`,t=>{t.tokens[i]={...store,origin:j,incarnation:s.replaced&&j===0?1:0};});
        else {
          const trueOwner=token.origin===j&&token.incarnation===(s.replaced&&j===0?1:0);
          const matches=mutant==="omit_owner"||token.id===store.id;
          const current=mutant==="omit_revision"||token.rev===store.rev;
          if(!matches){foreign++;continue;}
          if(!current){stale++;continue;}
          if(store.rev>=2)continue;
          add(`publish ${i} ${j}`,t=>{t.stores[j].rev++;t.stores[j].value++;},!trueOwner?"foreign incarnation accepted":token.rev!==store.rev?"stale token accepted":null);
        }
      }
      for(const {op,t,bad} of next){
        edges++;if(op.startsWith("publish"))accepted++;if(op.startsWith("replace"))replaced++;
        if(bad){const trace=[op];for(let j=k;j>=0;j=q[j].parent)trace.push(q[j].op);return {mutant,states:q.length,edges,bad,trace:trace.reverse()};}
        const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push({s:t,parent:k,op});if(q.length>10000)throw Error("state bound");}
      }
    }
    return {mutant,states:q.length,edges,foreign,stale,accepted,replaced};
  }
  const baseline=explore(),controls=["omit_owner","reuse_identity","omit_revision"].map(explore);
  if(baseline.bad||!baseline.foreign||!baseline.stale||!baseline.accepted||!baseline.replaced||controls.some(x=>!x.bad))throw Error("invalid/vacuous model");
  return {baseline,controls};
}
console.log(JSON.stringify(verifyStoreBound(),null,2));
