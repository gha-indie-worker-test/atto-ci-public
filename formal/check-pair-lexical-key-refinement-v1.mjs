// Bounded model only: no production compiler, allocator, Unicode grammar or AOT proof.
// Compare observable construction and aliasing against literal-key lowering.
// Unicode strings below exercise distinct abstract keys, not identifier admission.
function verify() {
  const names=['n','other','λ','é','e\u0301'];
  const vals=[-1,0,5,42,true,false,'value'];
  const modes=['const','val','let'], forms=['sugar','identifier','quoted','factory'];
  const outcomes=['literal','outer','missing','effect','trap'];
  function evalRhs(c,env,trace) {
    if(c.rhs==='missing') return {error:'unbound'};
    if(c.rhs==='outer') return env.has(c.binder)?{value:env.get(c.binder)}:{error:'unbound'};
    if(c.rhs==='effect'||c.rhs==='trap'){
      if(c.mode==='const') return {error:'nonconstexpr'};
      trace.push('rhs');
      if(c.rhs==='trap') return {error:'trap'};
    }
    return {value:c.value};
  }
  function reference(c){
    const trace=[],env=new Map(c.outer?[[c.binder,c.value]]:[]);
    const r=evalRhs(c,env,trace);
    return r.error?{error:r.error,trace}:{key:c.form==='sugar'?c.binder:c.key,value:r.value,aliasKey:c.form==='sugar'?c.binder:c.key,trace};
  }
  function lowered(c,mutant=''){
    const trace=[],env=new Map(c.outer?[[c.binder,c.value]]:[]);
    const staticKey=c.form==='sugar'?c.binder:c.key;
    if(mutant==='early-binder')env.set(c.binder,0);
    const r=evalRhs(c,env,trace);
    if(r.error)return {error:r.error,trace};
    const key=mutant==='lookup-key'&&env.has(staticKey)?String(env.get(staticKey)):staticKey;
    if(mutant==='twice'&&(c.rhs==='effect'))evalRhs(c,env,trace);
    const pair=Object.freeze([key,r.value]);
    const alias=pair;
    return {key:pair[0],value:pair[1],aliasKey:mutant==='alias-renames'?'alias':alias[0],trace};
  }
  let checked=0;
  const mutants={'early-binder':0,'lookup-key':0,'twice':0,'alias-renames':0};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  for(const binder of names)for(const key of names)for(const value of vals)
  for(const mode of modes)for(const form of forms)for(const rhs of outcomes)for(const outer of [false,true]){
    const c={binder,key,value,mode,form,rhs,outer};
    const expected=reference(c);
    if(!eq(expected,lowered(c)))throw Error(JSON.stringify(c));
    checked++;
    for(const m of Object.keys(mutants))if(!eq(expected,lowered(c,m)))mutants[m]++;
  }
  for(const [m,n] of Object.entries(mutants))if(!n)throw Error('surviving mutant '+m);
  return {checked,mutants};
}
console.log(JSON.stringify(verify()));
