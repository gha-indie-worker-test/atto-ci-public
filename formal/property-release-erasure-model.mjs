// Bounded reference model, not a compiler or binary-size proof.
function productionErasureModel() {
  // MODEL_ONLY: four declarations, two production and two test-only.
  // All codegen dependencies must be represented, classification trusted.
  const PROD=3, TEST=12, ALL=15;
  const assert=(x,m)=>{if(!x)throw Error(m)};
  const edges=(g,n)=>(g>>>(4*n))&ALL;
  // Independent worklist traversal; includes any edge in the supplied graph.
  function walk(g, roots, permitted=ALL) {
    let seen=0, pending=roots&permitted;
    while(pending) {
      const bit=pending&-pending, i=31-Math.clz32(bit);
      pending&=~bit;
      if(seen&bit)continue;
      seen|=bit;pending|=edges(g,i)&permitted&~seen;
    }
    return seen;
  }
  // Fixed-point production linker, refuse phase crossings before publication.
  function release(g, roots, testRoots, mutant="") {
    let live=roots|(mutant==="test-roots"?testRoots:0);
    for(let round=0;round<4;round++){
      let next=live;
      for(let i=0;i<4;i++)if(live&(1<<i)){
        let deps=edges(g,i);
        if(mutant==="ignore-prod-edge")deps&=~2;
        if(mutant!=="ignore-phase"&&(deps&TEST))return null;
        next|=deps;
      }
      if(next===live)break;
      live=next;
    }
    if(mutant!=="ignore-phase"&&(live&TEST))return null;
    return mutant==="retain-tests"?live|testRoots:live;
  }
  function validate(g,p,t,actual) {
    const all=walk(g,p), expected=(all&TEST)?null:walk(g,p,PROD);
    assert(actual===expected,"release projection mismatch");
    if(actual!==null){
      assert((actual&TEST)===0,"test symbol emitted");
      for(let i=0;i<4;i++)if(actual&(1<<i))
        assert((edges(g,i)&~actual)===0,"live dependency dropped");
    }
  }
  let cases=0,accepted=0,rejected=0,metamorphic=0;
  for(let g=0;g<65536;g++){
    for(let p=0;p<4;p++){
      const expected=release(g,p,0);
      for(let t=0;t<4;t++){
        const tr=t<<2, actual=release(g,p,tr);
        validate(g,p,tr,actual);
        assert(actual===expected,"test roots changed release");
        cases++;if(actual===null)rejected++;else accepted++;
      }
      // Arbitrarily flip all outgoing test-only edges: cannot affect
      // admission or production reachability, even for a rejected graph.
      assert(release(g^0xff00,p,0)===expected,"test-only edge noninterference");
      metamorphic++;
    }
  }
  const controls=[
    ["test-roots",0,1,4],
    ["ignore-phase",4,1,0],
    ["ignore-prod-edge",2,1,0],
    ["retain-tests",0,1,4]
  ];
  for(const [mutant,g,p,t] of controls){
    let detected=false;
    try{validate(g,p,t,release(g,p,t,mutant));}catch{detected=true}
    assert(detected,"mutation not caught: "+mutant);
  }
  // Positive: test depends on production, not the reverse.
  assert(release(1<<8,1,4)===1,"test->production is legal");
  // Negative: a transitive production dependency reaches a test node.
  assert(release(2|(4<<4),1,0)===null,"transitive leakage must refuse");
  return {scope:"MODEL_ONLY; finite four-declaration dependency graphs",graphs:65536,cases,accepted,rejected,metamorphic,mutants:controls.map(c=>c[0])};
}
console.log(JSON.stringify(productionErasureModel(), null, 2));
