function reference(preserve, outcome, absent) {
  switch(outcome.kind){
    case "throw": return {type:"Result",tag:"Err",payload:outcome.value};
    case "raise": case "panic": case "cancel": case "host": return outcome;
    case "return": {
      let v=outcome.value;
      if(v.type==="Result"){
        if(v.tag==="Err")return v;
        if(preserve||v.payload.type!=="Option")return v;
        v=v.payload;
      }
      if(!preserve&&v.type==="Option")
        return v.tag==="Some"?{type:"Result",tag:"Ok",payload:v.payload}:{type:"Result",tag:"Err",payload:absent()};
      return {type:"Result",tag:"Ok",payload:v};
    }
  }
}

function lowering(preserve, outcome, absent, mutant="") {
  if(outcome.kind==="throw")return {type:"Result",tag:"Err",payload:mutant==="replaceThrow"?{...outcome.value}:outcome.value};
  if(outcome.kind!=="return")return mutant==="catchTerminal"?{type:"Result",tag:"Err",payload:outcome.value}:outcome;
  const original=outcome.value;
  let payload=original;
  if(original.type==="Result"){
    if(original.tag==="Err")return mutant==="replaceErr"?{...original}:original;
    payload=original.payload;
  }
  const flatten=mutant==="ignorePreserve"||(!preserve&&mutant!=="ignoreNormalize");
  if(flatten&&payload.type==="Option"){
    if(payload.tag==="None")return mutant==="noneAsOk"?{type:"Result",tag:"Ok",payload}:{type:"Result",tag:"Err",payload:absent()};
    payload=payload.payload;
    if(mutant==="recursive"&&payload.type==="Option"){
      if(payload.tag==="None")return {type:"Result",tag:"Err",payload:absent()};
      payload=payload.payload;
    }
    return {type:"Result",tag:"Ok",payload};
  }
  return original.type==="Result"?original:{type:"Result",tag:"Ok",payload};
}

function verify() {
  const assert=(v,m)=>{if(!v)throw new Error(m)};
  const atoms=[{type:"int",v:0},{type:"int",v:42},{type:"void"},{type:"Error",id:1},{type:"Error",id:2}];
  const none={type:"Option",tag:"None"};
  const some=v=>({type:"Option",tag:"Some",payload:v});
  const ok=v=>({type:"Result",tag:"Ok",payload:v});
  const err=v=>({type:"Result",tag:"Err",payload:v});
  let vals=[...atoms,none];
  for(let i=0;i<3;i++){const old=vals;vals=[...atoms,none,...old.map(some),...old.map(ok),err(atoms[3]),err(atoms[4])];}
  const outcomes=[...vals.map(value=>({kind:"return",value})),...["throw","raise","panic","cancel","host"].flatMap(kind=>atoms.slice(3).map(value=>({kind,value})))];
  const mutants=["replaceThrow","replaceErr","catchTerminal","ignorePreserve","ignoreNormalize","noneAsOk","recursive"];
  const killed=new Set();let cases=0;
  for(const preserve of [false,true])for(const outcome of outcomes){
    const marker={type:"Error",name:"NoneError",id:3};
    let n=0,m=0;
    const want=reference(preserve,outcome,()=>{n++;return marker});
    const got=lowering(preserve,outcome,()=>{m++;return marker});
    const eq=(a,b)=>a===b||((a?.kind===b?.kind&&a?.type===b?.type&&a?.tag===b?.tag)&&a?.payload===b?.payload&&a?.value===b?.value);
    const same=(candidate,actual,count)=>eq(candidate,actual)&&count===n&&
      (outcome.kind!=="return"&&outcome.kind!=="throw"?candidate===outcome:
      outcome.kind==="return"&&outcome.value.type==="Result"&&outcome.value.tag==="Err"?candidate===outcome.value:true);
    assert(same(got,want,m),"reference/implementation disagreement");
    if(outcome.kind==="throw")assert(got.type==="Result"&&got.tag==="Err"&&got.payload===outcome.value,"throw must use canonical Err");
    cases++;
    for(const mutation of mutants){let k=0;const candidate=lowering(preserve,outcome,()=>{k++;return marker},mutation);if(!same(candidate,want,k))killed.add(mutation);}
  }
  assert(killed.size===mutants.length,"surviving mutations: "+mutants.filter(m=>!killed.has(m)));
  return {abstract_cases:cases,mutations_detected:killed.size,guest_executions:0,scope:"finite tagged outcome model, depth <= 3"};
}

console.log(JSON.stringify(verify()));
