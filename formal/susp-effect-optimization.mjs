// Finite source-free expression model; not an implementation refinement proof.
function verifyEffectOptimization() {
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const marked=new Set(["susp","suspends","⧖","∂"]);
  const markers=[...marked,null,"#","▽"];
  const atoms=[
    {kind:"value",effect:0,trace:["eval"]},
    {kind:"prefixReady",effect:1,trace:["eval"]},
    {kind:"pipelineReady",effect:1,trace:["eval"]},
    {kind:"prefixPending",effect:1,trace:["eval","wait","resume"]},
    {kind:"pipelinePending",effect:1,trace:["eval","wait","resume"]},
    {kind:"park",effect:0,trace:["park","unpark"]}
  ].map(({kind,effect,trace})=>({ast:{kind},effect,trace}));
  const extend=xs=>{
    const result=[];
    for(const x of xs){
      result.push({ast:{kind:"skip",a:x.ast},effect:x.effect,trace:[]});
      result.push({ast:{kind:"take",a:x.ast},effect:x.effect,trace:x.trace.slice()});
      result.push({ast:{kind:"call",a:x.ast},effect:x.effect,trace:[...x.trace,"call"]});
      for(const y of xs)result.push({ast:{kind:"seq",a:x.ast,b:y.ast},
          effect:x.effect+y.effect,trace:[...x.trace,...y.trace]});
    }
    return result;
  };
  const words=[...atoms,...extend(atoms)];
  const corpus=[...atoms,...extend(atoms),...extend(words)];
  function requiresEffect(ast,mutant){
    switch(ast.kind){
      case "prefixReady":case "pipelineReady":return mutant!=="eraseReadyBeforeCheck";
      case "prefixPending":case "pipelinePending":return true;
      case "skip":return mutant==="eraseDeadBeforeCheck"?false:requiresEffect(ast.a,mutant);
      case "take":case "call":return requiresEffect(ast.a,mutant);
      case "seq":return requiresEffect(ast.a,mutant)||requiresEffect(ast.b,mutant);
      case "value":case "park":return false;
      default:throw Error("unknown AST kind");
    }
  }
  function lower(ast,mutant){
    switch(ast.kind){
      case "value":return ["eval"];
      case "prefixReady":case "pipelineReady":
        return mutant==="forceYield"?["eval","wait","resume"]:
               mutant==="duplicateOperand"?["eval","eval"]:["eval"];
      case "prefixPending":case "pipelinePending":return ["eval","wait","resume"];
      case "park":return mutant==="conflateParking"?["wait","resume"]:["park","unpark"];
      case "skip":return [];
      case "take":return lower(ast.a,mutant);
      case "call":return [...lower(ast.a,mutant),"call"];
      case "seq":return [...lower(ast.a,mutant),...lower(ast.b,mutant)];
      default:throw Error("unknown AST kind");
    }
  }
  function verifyOne(x,marker,mutant){
    const expected=marked.has(marker)||(marker===null&&x.effect===0);
    const actual=marked.has(marker)||(marker===null&&!requiresEffect(x.ast,mutant));
    check(expected===actual,"static admission mismatch");
    if(actual)check(JSON.stringify(lower(x.ast,mutant))===JSON.stringify(x.trace),
                     "dynamic effect/operand trace mismatch");
    return actual;
  }
  let accepted=0,rejected=0,steps=0;
  for(const x of corpus)for(const marker of markers){
    if(verifyOne(x,marker,null)){accepted++;steps+=x.trace.length}
    else rejected++;
  }
  const mutants={
    eraseReadyBeforeCheck:[atoms[1],null],
    eraseDeadBeforeCheck:[{ast:{kind:"skip",a:atoms[3].ast},effect:1,trace:[]},null],
    forceYield:[atoms[2],"susp"],
    duplicateOperand:[atoms[1],"susp"],
    conflateParking:[atoms[5],null]
  };
  const counterexamples={};
  for(const [m,[x,marker]] of Object.entries(mutants)){
    try{verifyOne(x,marker,m)}catch(e){counterexamples[m]=e.message}
    check(Object.hasOwn(counterexamples,m),"undetected mutant "+m);
  }
  check(accepted+rejected===corpus.length*markers.length,"incomplete enumeration");
  return {scope:"finite abstract syntax and trace model; no production compiler or allocation proof",
          expressionInstances:corpus.length,markerCases:accepted+rejected,accepted,rejected,
          referenceTraceOperations:steps,negativeControls:Object.keys(counterexamples).length,counterexamples};
}
console.log(JSON.stringify(verifyEffectOptimization()));
