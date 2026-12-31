// Bounded abstract scalar transfer observable-state model; not compiler refinement.
// slots counts logical published bindings, not allocations; trace counts abstract RHS evaluations.
// Admission is supplied as an oracle, not derived from a parser/type checker. Shadow source is a pre-binding snapshot.
// Seven signed i64 boundary values, three RHS outcomes, two assignment forms and six admission classes.
// Independent mathematical bounds oracle versus wrapped signed-add sign test; eight mutation controls.
// Run: node formal/scalar-transfer-observable-rollback.mjs
function verifyScalarTransfer(){
 const min=-(1n<<63n),max=(1n<<63n)-1n;
 const values=[min,min+1n,-1n,0n,1n,max-1n,max];
 const ops=["set","shadow"];
 const rhsModes=["value","throw","add"];
 const admissions=["valid","immutable","unbound","self","noncopy","wrong-type"];
 const same=(a,b)=>JSON.stringify(a,(_,v)=>typeof v==="bigint"?v.toString():v)===JSON.stringify(b,(_,v)=>typeof v==="bigint"?v.toString():v);
 function spec(s,c){
  if(c.admission!=="valid")return {status:"reject",source:s.source,dst:s.dst,slots:s.slots,trace:[]};
  const trace=["rhs"];
  let value=s.source;
  if(c.rhs==="throw")return {status:"throw",source:s.source,dst:s.dst,slots:s.slots,trace};
  if(c.rhs==="add"){value+=c.delta;if(value<min||value>max)return {status:"overflow",source:s.source,dst:s.dst,slots:s.slots,trace}}
  return {status:"ok",source:s.source,dst:value,slots:s.slots+Number(c.op==="shadow"),trace};
 }
 function candidate(s,c,mutant){
  let r={status:"ok",source:s.source,dst:s.dst,slots:s.slots,trace:[]};
  if(c.admission!=="valid"){
   if(mutant==="evaluate-rejected")r.trace.push("rhs");
   r.status="reject";return r;
  }
  if(mutant==="publish-before-eval")r.dst=0n;
  if(mutant==="publish-shadow-before-eval"&&c.op==="shadow")r.slots++;
  let v=mutant==="read-shadow-first"&&c.op==="shadow"?0n:s.source;
  r.trace.push("rhs");
  if(mutant==="repeat-rhs")r.trace.push("rhs");
  if(c.rhs==="throw"){r.status="throw";return r}
  if(c.rhs==="add"){
   let sum=BigInt.asIntN(64,v+c.delta);
   const over=(v<0n)===(c.delta<0n)&&(v<0n)!==(sum<0n);
   if(over&&mutant!=="wrap-overflow"){r.status="overflow";return r}
   v=sum;
  }
  r.dst=v;
  if(c.op==="shadow"&&mutant!=="reuse-shadow-slot"&&mutant!=="publish-shadow-before-eval")r.slots++;
  if(mutant==="consume-source")r.source=0n;
  return r;
 }
 const muts=["publish-before-eval","publish-shadow-before-eval","evaluate-rejected","read-shadow-first","repeat-rhs","wrap-overflow","reuse-shadow-slot","consume-source"];
 const counterexamples={};let cases=0,success=0,throws=0,overflows=0,rejections=0;
 for(const source of values)for(const dst of values)for(const op of ops)for(const rhs of rhsModes)for(const admission of admissions)for(const delta of values){
  const s={source,dst,slots:2},c={op,rhs,admission,delta};
  const expected=spec(s,c),actual=candidate(s,c,"");
  if(!same(expected,actual))throw Error("baseline mismatch");
  cases++;if(expected.status==="ok")success++;else if(expected.status==="throw")throws++;else if(expected.status==="overflow")overflows++;else rejections++;
  for(const m of muts)if(!Object.hasOwn(counterexamples,m)&&!same(expected,candidate(s,c,m)))counterexamples[m]={source:source.toString(),dst:dst.toString(),op,rhs,admission,delta:delta.toString()};
 }
 if(Object.keys(counterexamples).length!==muts.length||cases!==12348||success!==1204||throws!==686||overflows!==168||rejections!==10290)throw Error("coverage drift "+cases);
 return {cases,success,throws,overflows,rejections,counterexamples};
}
console.log(JSON.stringify(verifyScalarTransfer()));
