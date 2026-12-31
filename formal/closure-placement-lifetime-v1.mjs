// Model-only: no claim of compiler fact completeness, guest allocation or production refinement.
// SSA requires a separate checked scalar replacement proof; boundedStack is an independent
// layout/budget proof. Continuation and actor arena assume checked ownership and layout.
// Run: node formal/closure-placement-lifetime-v1.mjs
function verifyClosurePlacementV1() {
  // Abstract demand bits, relative to the creating activation.
  const LOCAL=1, DEFER=2, SUSPEND=4, CALLER=8, ACTOR=16, OPAQUE=32, CROSS=64, UNKNOWN=128;
  const sameFrame=LOCAL|DEFER;
  const covers=(uses,capacity)=>(uses&~capacity)===0;
  // This restricted profile assumes no FFI retention or cross-actor transfer.
  // A rejected optimization is NOT a source-language diagnostic.
  function choose(uses,loan,borrow,identity,scalarProof,boundedStack,complete,mutant=0) {
    if ((!complete || (uses&UNKNOWN)) && mutant!==1) return "NO_OPT";
    if ((uses&(OPAQUE|CROSS)) && mutant!==2) return "NO_OPT";
    if (borrow && !covers(uses,loan) && mutant!==3) return "INVALID_LOAN";
    if (scalarProof && !borrow && (!identity||mutant===4) && covers(uses,sameFrame)) return "SSA";
    if ((boundedStack||mutant===5) && covers(uses,sameFrame|(mutant===6?SUSPEND:0))) return "STACK";
    if (covers(uses,sameFrame|SUSPEND)) return "CONTINUATION";
    if (boundedStack && covers(uses,sameFrame|CALLER)) return "CALLER";
    if (covers(uses,sameFrame|SUSPEND|CALLER|ACTOR)) return "ACTOR_ARENA";
    if(mutant===2) return "ACTOR_ARENA";
    return "NO_OPT";
  }
  // Independent set-enumeration oracle: each demand must be served by a
  // valid region, and the referent itself must cover every demand.
  const regions=[
    ["SSA",[0,1]],["STACK",[0,1]],["CONTINUATION",[0,1,2]],
    ["CALLER",[0,1,3]],["ACTOR_ARENA",[0,1,2,3,4]]
  ];
  function oracle(uses,loan,borrow,identity,scalarProof,boundedStack,complete) {
    const demand=Array.from({length:8},(_,i)=>i).filter(i=>Math.floor(uses/2**i)%2===1);
    if (!complete || demand.some(i=>i>=5)) return "NO_OPT";
    const lifetime=Array.from({length:5},(_,i)=>i).filter(i=>Math.floor(loan/2**i)%2===1);
    if (borrow && demand.some(i=>!lifetime.includes(i))) return "INVALID_LOAN";
    for (const [placement,service] of regions) {
      if (placement==="SSA" && (borrow||identity||!scalarProof)) continue;
      if ((placement==="STACK"||placement==="CALLER") && !boundedStack) continue;
      if (demand.every(i=>service.includes(i))) return placement;
    }
    return "NO_OPT";
  }
  const counts={}, mutants=Array(6).fill(0), witnesses=Array(6).fill(null);
  let checked=0;
  for(let uses=0;uses<256;uses++)for(let loan=0;loan<32;loan++)for(let flags=0;flags<32;flags++){
    const args=[uses,loan,...Array.from({length:5},(_,i)=>Boolean(flags&(1<<i)))];
    const want=oracle(...args),got=choose(...args);
    if(got!==want) throw Error(JSON.stringify({args,want,got}));
    counts[got]=(counts[got]||0)+1;checked++;
    for(let m=1;m<=6;m++){
      const faulty=choose(...args,m);
      if(faulty!==want){mutants[m-1]++;witnesses[m-1]??={uses,loan,flags,want,faulty};}
    }
  }
  if(checked!==262144||mutants.some(n=>n===0)||regions.some(([p])=>!counts[p])) throw Error("vacuous coverage");
  // Explicit same-frame defer vs cross-suspension and independent loan checks.
  const expect=(want,...args)=>{const got=choose(...args);if(got!==want)throw Error(`${want}: ${got}`);};
  expect("STACK",LOCAL|DEFER,31,true,false,false,true,true);
  expect("CONTINUATION",LOCAL|SUSPEND,31,false,false,true,true,true);
  expect("INVALID_LOAN",LOCAL|SUSPEND,LOCAL,true,false,false,true,true);
  expect("CALLER",LOCAL|CALLER,31,false,false,true,true,true);
  expect("ACTOR_ARENA",CALLER|SUSPEND,31,false,false,true,true,true);
  expect("NO_OPT",UNKNOWN,31,false,false,true,true,true);
  expect("NO_OPT",CROSS,31,false,false,true,true,true);
  expect("NO_OPT",LOCAL,31,false,false,true,true,false);
  return {checked,counts,mutants,witnesses,explicit:8};
}
console.log(JSON.stringify(verifyClosurePlacementV1()));
