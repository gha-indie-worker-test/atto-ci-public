// Bounded reference only. Two distinct owner slots, one-bit generations, conservative possible-origin join.
// No claim of runtime or typed-MIR correspondence, no generation wrap or concurrency.
function check(){
  // Each state is a CFG join abstraction, with at most two original owners,
  // 2 generations and 2 paths. The actual path's selected root may be either.
  // Protect *all* possible roots until last use; no runtime tag assumptions.
  let cases=0,accepted=0,denied=0;const mutants={unionLive:0,ignoreGeneration:0,selectedOnlyFreeze:0,dropOriginAtJoin:0,ignorePin:0};
  const require=(ok,msg)=>{if(!ok)throw Error(msg)};
  for(let origins=1;origins<4;origins++)for(let live=0;live<4;live++)for(let captured=0;captured<4;captured++)for(let current=0;current<4;current++)
  for(let writes=0;writes<4;writes++)for(let suspended=0;suspended<2;suspended++)for(let pinned=0;pinned<4;pinned++){
    const genMatch=(~(captured^current))&3;
    const legal=(o, l, g, w, p)=>(o&l)===o&&(o&g)===o&&(o&w)===0&&(!suspended||(o&p)===o);
    const permit=legal(origins,live,genMatch,writes,pinned);
    // Independent per-path verifier; every possible concrete selected owner
    // must still denote a live generation and must be protected against writes.
    const paths=[0,1].filter(i=>origins&(1<<i));
    const safe=paths.every(i=>Boolean(live&(1<<i))&&((captured>>i)&1)===((current>>i)&1)&&!(writes&(1<<i))&&(!suspended||Boolean(pinned&(1<<i))));
    require(permit===safe,"abstract / per-path disagreement");
    cases++;if(permit)accepted++;else denied++;
    if(!safe){
      if((origins&live)!==0&&(origins&genMatch)===origins&&(origins&writes)===0&&(!suspended||(origins&pinned)===origins))mutants.unionLive++;
      if(legal(origins,live,3,writes,pinned))mutants.ignoreGeneration++;
      const first=1<<paths[0];
      if(legal(origins,live,genMatch,writes&first,pinned))mutants.selectedOnlyFreeze++;
      if(legal(first,live,genMatch,writes,pinned))mutants.dropOriginAtJoin++;
      if(legal(origins,live,genMatch,writes,3))mutants.ignorePin++;
    }
  }
  require(Object.values(mutants).every(x=>x>0),"ineffective negative control");
  return {cases,accepted,denied,mutants};
}
console.log(JSON.stringify(check()));
