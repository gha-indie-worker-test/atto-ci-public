// Abstract bounded invocation selection and evaluation trace; not compiler refinement.
function verify() {
  const assert = (v, msg) => { if (!v) throw Error(msg); };
  const receivers = ["localCallable","globalCallable","numericMember","unresolved"];
  const boundaries = ["semicolon","groupClose","newline","brace","EOF","outerComma"];
  const eq = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  let cases = 0, accepted = 0, ordinary = 0, rejected = 0;
  const mutants = {missingBoundary:0, shadowIgnored:0, fallbackAfterError:0, doubleEval:0, reverseEval:0, wrongArgLimit:0};
  // Explicit invocation plan has no type/arity-driven syntax retry.
  function actual(receiver, boundary, signed, alternate, items, arity, failAt, mutant) {
    const callable = receiver==="localCallable" || receiver==="globalCallable" ||
      (mutant==="shadowIgnored" && receiver==="numericMember");
    const explicit = boundary==="semicolon" || boundary==="groupClose" ||
      mutant==="missingBoundary";
    if (!callable) return receiver==="numericMember" && signed && alternate
      ? {kind:"ordinary",trace:["ordinary"]} : {kind:"reject",trace:[]};
    if (!explicit || (mutant!=="wrongArgLimit" && items!==arity) || items===0) {
      return mutant==="fallbackAfterError" && alternate ? {kind:"ordinary",trace:["ordinary"]} : {kind:"reject",trace:[]};
    }
    const trace=["receiver"];
    const indexes=Array.from({length:items},(_,i)=>i);
    if(mutant==="reverseEval") indexes.reverse();
    for(const i of indexes) {
      trace.push("arg"+i);
      if(mutant==="doubleEval")trace.push("arg"+i);
      if(i===failAt)return {kind:"error",trace};
    }
    trace.push("invoke");
    return {kind:"call",trace};
  }
  // Independent expected trace: prefix of source-order list, stopping on failure.
  for(const r of receivers)for(const b of boundaries)for(const signed of [false,true])for(const alt of [false,true])
  for(let n=0;n<=4;n++)for(let arity=0;arity<=4;arity++)for(let fail=-1;fail<n;fail++){
    let expected;
    if(r==="numericMember" && signed && alt)expected={kind:"ordinary",trace:["ordinary"]};
    else if(!["localCallable","globalCallable"].includes(r)||!["semicolon","groupClose"].includes(b)||n!==arity||n===0)
      expected={kind:"reject",trace:[]};
    else {
      const all=["receiver",...Array.from({length:n},(_,i)=>"arg"+i),"invoke"];
      expected=fail===-1?{kind:"call",trace:all}:{kind:"error",trace:all.slice(0,fail+2)};
    }
    const result=actual(r,b,signed,alt,n,arity,fail,"none");
    assert(eq(result,expected),"unexpected trace");
    cases++;
    if(result.kind==="ordinary")ordinary++;
    else if(result.kind==="reject")rejected++;
    else accepted++;
    for(const m of Object.keys(mutants))if(!eq(actual(r,b,signed,alt,n,arity,fail,m),expected))mutants[m]++;
  }
  assert(Object.values(mutants).every(x=>x>0),"mutation survived");
  return {cases,accepted,ordinary,rejected,mutants,bounds:"0..4 args/formals, one failure index, four receiver classes, six boundaries"};
}
console.log(JSON.stringify(verify()));
