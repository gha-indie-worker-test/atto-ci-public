// Abstract conditional-return value/trace model; no production compiler refinement.
// Contract: atto-spec language/conditional-return-v1.md blob 6909526da0d4c7bc10fd5a080072a8a75948a608.
function verifyConditionalReturn() {
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const require=(v,m)=>{if(!v)throw Error(m)};
  const val=(type,value)=>({type,value});
  const carrier=(type,tag,payload)=>({type,tag,payload});
  const values=[val("int",0),val("int",1),val("int",-1),val("int",42),val("bool",false),val("bool",true),
    ...["int","bool"].flatMap(t=>{const zero=val(t,t==="int"?0:false),one=val(t,t==="int"?42:true);return [carrier("Option","None",null),carrier("Option","Some",zero),carrier("Option","Some",one),carrier("Result","Err",val("error","E")),carrier("Result","Ok",zero),carrier("Result","Ok",one)]}),
    {type:"throw",value:"E_OPERAND"}];
  const selectors=[null,[val("int",0)],[val("int",42)],[val("int",1),val("int",-1),val("int",42)],[val("bool",false)],[val("bool",true)]];
  // Independent table oracle: classify before emitting any modeled effects.
  function oracle(v,s){
    if(v.type==="throw")return {outcome:"throw",value:v.value};
    if(s!==null){
      if(!["int","bool"].includes(v.type)||s.some(x=>x.type!==v.type))return {outcome:"reject"};
      return s.some(x=>x.value===v.value)?{outcome:"return",value:v}:{outcome:"fallthrough"};
    }
    if(v.type==="Option"||v.type==="Result")return ["Some","Ok"].includes(v.tag)?{outcome:"return",value:v.payload}:{outcome:"fallthrough"};
    return (v.type==="int"?v.value!==0:v.value===true)?{outcome:"return",value:v}:{outcome:"fallthrough"};
  }
  function lowering(v,s,mutant){
    // This intentionally models type admission before evaluation, not a parser.
    if(v.type!=="throw"&&s!==null&&(!["int","bool"].includes(v.type)||s.some(x=>x.type!==v.type))&&mutant!=="coerce")return {outcome:"reject",trace:[]};
    const trace=["eval"];
    if(mutant==="duplicate")trace.push("eval");
    if(v.type==="throw")return mutant==="swallow"?{outcome:"fallthrough",trace}:{outcome:"throw",value:v.value,trace};
    const tagged=v.type==="Option"||v.type==="Result";
    let approved;
    if(s!==null)approved=s.some(x=>mutant==="coerce"?Number(x.value)===Number(v.value):x.type===v.type&&x.value===v.value);
    else if(tagged)approved=(v.tag==="Some"||v.tag==="Ok")&&(mutant!=="recursiveTruth"||Boolean(v.payload.value));
    else approved=v.type==="int"?v.value!==0:v.value===true;
    if(approved){
      if(tagged)trace.push("transfer");
      trace.push("returnCleanup");
      return {outcome:"return",value:tagged?v.payload:v,trace};
    }
    if(tagged&&mutant!=="leak")trace.push("discardCarrier");
    return {outcome:"fallthrough",trace};
  }
  function expectedTrace(v,o){
    if(o.outcome==="reject")return [];
    if(o.outcome==="throw")return ["eval"];
    const tagged=["Option","Result"].includes(v.type);
    if(o.outcome==="return")return tagged?["eval","transfer","returnCleanup"]:["eval","returnCleanup"];
    return tagged?["eval","discardCarrier"]:["eval"];
  }
  const cases=values.flatMap(v=>selectors.map(s=>({v,s,o:oracle(v,s)})));
  let accepted=0,rejected=0,returning=0,fallthrough=0,throws=0;
  for(const {v,s,o} of cases){
    const a=lowering(v,s,null),{trace,...out}=a;
    require(eq(out,o)&&eq(trace,expectedTrace(v,o)),"single statement mismatch");
    if(o.outcome==="reject")rejected++;else accepted++;
    if(o.outcome==="return")returning++;if(o.outcome==="fallthrough")fallthrough++;if(o.outcome==="throw")throws++;
  }
  // Sequences of admitted statements; no later operand may run after return/throw.
  const legal=cases.filter(c=>c.o.outcome!=="reject");
  const words=[[]];for(let n=1;n<=3;n++)for(const w of words.filter(w=>w.length===n-1))for(const c of legal)words.push([...w,c]);
  let sequences=0,events=0;
  for(const w of words){
    const expected=[];let stop=false;
    for(const c of w){if(stop)break;expected.push(...expectedTrace(c.v,c.o));stop=c.o.outcome!=="fallthrough"}
    if(!stop)expected.push("fallback");
    const actual=[];let terminal=false;
    for(const c of w){const a=lowering(c.v,c.s,null);actual.push(...a.trace);if(a.outcome==="return"||a.outcome==="throw"){terminal=true;break}}
    if(!terminal)actual.push("fallback");
    require(eq(expected,actual),"sequence trace mismatch");sequences++;events+=actual.length;
  }
  const controls={};
  for(const mutant of ["duplicate","coerce","recursiveTruth","swallow","leak"]){
    const found=cases.find(({v,s,o})=>{const {trace,...out}=lowering(v,s,mutant);return !eq(out,o)||!eq(trace,expectedTrace(v,o))});
    require(found,"undetected mutation "+mutant);controls[mutant]={type:found.v.type,tag:found.v.tag??null,selector:found.s};
  }
  const lazy=legal.find(c=>c.o.outcome==="return"),later=legal.find(c=>c.o.outcome==="throw");
  require(lazy&&later,"missing laziness witnesses");
  const eager=[...lowering(lazy.v,lazy.s,null).trace,...lowering(later.v,later.s,null).trace];
  require(!eq(eager,expectedTrace(lazy.v,lazy.o)),"undetected eager fallback");controls.eagerFallback=true;
  return {cases:cases.length,accepted,rejected,returning,fallthrough,throws,sequences,events,controls};
}
console.log(JSON.stringify(verifyConditionalReturn()));
