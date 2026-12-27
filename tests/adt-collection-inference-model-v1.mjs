// Bounded reference model, not compiler or guest evidence.
function verifyCompositionModels(){
  const check=(condition,message)=>{if(!condition)throw Error(message)};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const None=()=>({tag:"None"}), Some=v=>({tag:"Some",v}), Ok=v=>({tag:"Ok",v}), Err=e=>({tag:"Err",e});
  const domain=[0,1,false,true,"", "x", {tag:"Unit"}];
  const errors=["E0","E1"];
  function transposeOR(x){return x.tag==="None"?Ok(None()):x.v.tag==="Ok"?Ok(Some(x.v.v)):Err(x.v.e)}
  function transposeRO(x){return x.tag==="Err"?Some(Err(x.e)):x.v.tag==="None"?None():Some(Ok(x.v.v))}
  const or=[None(),...domain.map(x=>Some(Ok(x))),...errors.map(x=>Some(Err(x)))];
  const ro=[Ok(None()),...domain.map(x=>Ok(Some(x))),...errors.map(Err)];
  let transpose=0,flatten=0,records=0,tuples=0,bundles=0,queues=0;
  for(const x of or){check(eq(transposeRO(transposeOR(x)),x),"OR roundtrip");transpose++;}
  for(const x of ro){check(eq(transposeOR(transposeRO(x)),x),"RO roundtrip");transpose++;}
  check(!eq(None(),Some(None())),"presence");
  function flattenResult(x){return x.tag==="Err"?x:x.v}
  for(const v of domain){check(eq(flattenResult(Ok(Ok(v))),Ok(v)),"flatten success");flatten++;}
  for(const e of errors){check(eq(flattenResult(Ok(Err(e))),Err(e)),"flatten inner error");check(eq(flattenResult(Err(e)),Err(e)),"flatten outer error");flatten+=2;}
  const types=["int","bool","string","Unit"];
  const keys=["a","b","c"];
  function shape(fields){const sorted=[...fields].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);if(new Set(sorted.map(x=>x[0])).size!==sorted.length)throw Error("duplicate field");return ["Record",sorted]}
  function perms(a){return a.length===0?[[]]:a.flatMap((x,i)=>perms(a.filter((_,j)=>i!==j)).map(t=>[x,...t]))}
  for(const a of types)for(const b of types)for(const c of types){
    const fs=keys.map((k,i)=>[k,[a,b,c][i]]);
    for(const p of perms(fs)){check(eq(shape(p),shape(fs)),"record order");records++;}
    for(let i=0;i<3;i++)for(const t of types.filter(t=>t!==fs[i][1])){
      const changed=fs.map((f,j)=>i===j?[f[0],t]:f);
      check(!eq(shape(changed),shape(fs)),"record mismatch");records++;
    }
  }
  let duplicate=false;try{shape([["a","int"],["a","int"]])}catch{duplicate=true}check(duplicate,"duplicate record field");
  for(const a of types)for(const b of types){
    const x=["Tuple",a,b],y=["Tuple",b,a];
    check(eq(x,y)===(a===b),"ordered tuple identity");tuples++;
    check(!eq(["Unit"],["Tuple"])&&!eq(["Tuple"],["Record",[]])&&!eq(["Record",[]],["Map","string","Any"]),"empty identity");tuples++;
    check(!eq(["Array",a],["List",a]),"collection identity");tuples++;
  }
  // Restricted seed model: only a named length hole can refine size.
  function infer(seed,mode,actual){if(mode==="hole")return {...seed,size:actual};if(mode==="fixed"&&actual===seed.size)return {...seed};return null}
  for(const type of types)for(let n=0;n<=4;n++)for(let m=0;m<=4;m++){
    const seed={type,size:n,layout:"soa"},snapshot={...seed};
    const fixed=infer(seed,"fixed",m),hole=infer(seed,"hole",m);
    check((fixed!==null)===(n===m),"fixed constraint");
    check(eq(hole,{type,size:m,layout:"soa"}),"named hole refinement");
    check(eq(seed,snapshot),"seed persistence");bundles+=3;
  }
  // Independent array reference versus immutable ring implementation, all traces length 0..7.
  // Reject full push and empty pop without mutating state; compare ordered contents after each step.
  const ops=["push0","push1","pop"];
  function ringStep(r,op,cap){
    const next={slots:r.slots.slice(),head:r.head,len:r.len};
    if(op==="pop"){
      if(!r.len)return [next,None()];
      const value=next.slots[next.head];next.slots[next.head]=null;next.head=(next.head+1)%cap;next.len--;return [next,Some(value)];
    }
    if(r.len===cap)return [next,Err("full")];
    next.slots[(r.head+r.len)%cap]=op==="push0"?0:1;next.len++;return [next,Ok(null)];
  }
  function reference(q,op,cap){
    if(op==="pop")return q.length?[q.slice(1),Some(q[0])]:[q.slice(),None()];
    if(q.length===cap)return [q.slice(),Err("full")];
    return [[...q,op==="push0"?0:1],Ok(null)];
  }
  function visit(r,q,cap,depth){
    check(r.len===q.length&&r.len>=0&&r.len<=cap,"queue bound");
    check(eq(Array.from({length:r.len},(_,i)=>r.slots[(r.head+i)%cap]),q),"queue FIFO");
    if(!depth)return;
    for(const op of ops){
      const before=JSON.stringify(r),[nr,out]=ringStep(r,op,cap),[nq,want]=reference(q,op,cap);
      check(eq(out,want),"queue result");check(JSON.stringify(r)===before,"queue persistence");
      queues++;visit(nr,nq,cap,depth-1);
    }
  }
  for(let cap=1;cap<=3;cap++)visit({slots:Array(cap).fill(null),head:0,len:0},[],cap,7);
  return {transpose,flatten,records,tuples,bundles,queueTransitions:queues,scope:"FINITE_REFERENCE_MODEL_ONLY"};
}
console.log(JSON.stringify(verifyCompositionModels()));
