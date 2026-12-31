// Model only. Capture ordinals are abstract, not frame addresses.
// Assumes independent resources, source declaration order matching capture order,
// atomic successful initialization/transfer and total nonreentrant destructors.
// Invariant: each committed owned resource belongs to exactly one owner;
// a borrow creates no owned resource. Drain in reverse initialization order.
// By induction on committed prefix and atomic transfer, all live resources
// are conserved until exactly-once destruction. Not a compiler/refinement proof.
// Run: node formal/closure-owned-capture-cleanup-v1.mjs
function verifyCaptureCleanup() {
  // 0: borrow (not owned); 1: move source-owned resource; 2: fresh owned value.
  // A successful move commits ownership atomically. Failed initializers have no
  // committed new resource; their internal cleanup is a separate obligation.
  // Destructors here are total, nonthrowing and nonreentrant. No concurrency.
  const run=(modes,success,transfer,mut=0)=>{
    const source=new Set(modes.flatMap((m,i)=>m===1?[i]:[])), env=new Set(), log=[];
    let prefix=0;
    for(let i=0;i<modes.length;i++){
      if(i===success){if(mut===1){prefix++;if(modes[i]!==0)env.add(i);}break;}
      const m=modes[i];
      if(m===1&&mut!==2)source.delete(i);
      if(m!==0||mut===3)env.add(i);
      prefix++;
    }
    // Atomic whole-environment transfer; source cleanup must not drop captures
    // now owned by the receiver. Failed partial initialization never transfers.
    const dest=new Set();
    if(transfer&&success===modes.length){for(const i of env)dest.add(i);if(mut!==4)env.clear();}
    function drain(set,owner){
      const order=[...set].sort((a,b)=>mut===5?a-b:b-a);
      for(const i of order){log.push(owner+":"+i);set.delete(i);}
    }
    if(mut!==6||success===modes.length)drain(env,"env");
    drain(source,"source");
    drain(dest,"dest");
    return {log,prefix,live:source.size+env.size+dest.size};
  };
  function oracle(modes,success,transfer){
    const order=Array.from({length:modes.length},(_,i)=>i).reverse();
    const capture=order.filter(i=>i<success&&modes[i]!==0);
    const source=order.filter(i=>i>=success&&modes[i]===1);
    const format=(owner,ids)=>ids.map(i=>owner+":"+i);
    const log=transfer&&success===modes.length?[...format("source",source),...format("dest",capture)]:[...format("env",capture),...format("source",source)];
    return {log,prefix:success,live:0};
  }
  let cases=0,partial=0,transfers=0;const counts=Array(6).fill(0),witnesses=Array(6).fill(null);
  for(let n=0;n<=7;n++)for(let pattern=0;pattern<3**n;pattern++){
    const modes=Array.from({length:n},(_,i)=>Math.floor(pattern/3**i)%3);
    for(let success=0;success<=n;success++)for(const transfer of [false,true]){
      const want=oracle(modes,success,transfer),got=run(modes,success,transfer);
      if(JSON.stringify(got)!==JSON.stringify(want))throw Error(JSON.stringify({modes,success,transfer,want,got}));
      const dropped=got.log.map(x=>Number(x.split(":")[1]));
      const expectedResources=modes.flatMap((m,i)=>m===1||(m===2&&i<success)?[i]:[]);
      if(dropped.length!==expectedResources.length||new Set(dropped).size!==dropped.length||expectedResources.some(i=>!dropped.includes(i)))throw Error("resource conservation");
      cases++;if(success<n)partial++;else if(transfer)transfers++;
      for(let m=1;m<=6;m++){
        const bad=run(modes,success,transfer,m);
        if(JSON.stringify(bad)!==JSON.stringify(want)){counts[m-1]++;witnesses[m-1]??={modes,success,transfer,want,bad};}
      }
    }
  }
  if(cases!==49208||counts.some(x=>x===0))throw Error(JSON.stringify({cases,counts}));
  return {cases,partial,transfers,mutants:counts,witnesses};
}
console.log(JSON.stringify(verifyCaptureCleanup()));
