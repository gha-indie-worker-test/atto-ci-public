// Run: node formal/typed-local-loan-scope-identity-bounded-v1.js
function verifyScopeIdentityCuts(){
  // MODEL_ONLY: immutable scope identities represented by binary tree paths.
  // Depth <= 4, one receipt at a time. No runtime or lowering claim.
  const paths=[""];
  for(let d=0;d<4;d++)for(const p of paths.filter(x=>x.length===d))paths.push(p+"0",p+"1");
  const prefixes=p=>Array.from({length:p.length+1},(_,i)=>p.slice(0,i+1-1));
  function oracle(from,to,receipt,live){
    const exited=new Set(prefixes(from).filter(p=>!prefixes(to).includes(p)));
    return live&&exited.has(receipt);
  }
  function release(from,to,receipt,live,mutant=""){
    if(!live||!from.startsWith(receipt))return false;
    if(mutant==="depth-only")return receipt.length>to.length;
    let lca=0;
    while(lca<Math.min(from.length,to.length)&&from[lca]===to[lca])lca++;
    if(mutant==="inclusive-cut")return receipt.length>=lca;
    if(mutant==="skip-inner")return receipt.length>lca&&receipt!==from;
    return receipt.length>lca;
  }
  let checks=0, releases=0, retained=0, compositions=0;
  const mutants=["depth-only","inclusive-cut","skip-inner"],witnesses={};
  for(const from of paths)for(const to of paths)for(const receipt of prefixes(from))for(const live of [false,true]){
    const want=oracle(from,to,receipt,live),got=release(from,to,receipt,live);
    checks++;
    if(want!==got)throw Error(JSON.stringify({from,to,receipt,live,want,got}));
    if(got)releases++;else retained++;
    for(const mutant of mutants)if(!witnesses[mutant]&&release(from,to,receipt,live,mutant)!==want)witnesses[mutant]={from,to,receipt,live,want};
    // Split only along a valid ancestor cut on the source branch; arbitrary
    // intermediate sibling transitions may destroy receipts and are not equivalent.
    for(const mid of prefixes(from).filter(p=>p.startsWith(prefixes(from).filter(q=>to.startsWith(q)).at(-1)))){
      const first=release(from,mid,receipt,live);
      const second=release(mid,to,receipt,live&&!first);
      compositions++;
      if(Number(first)+Number(second)!==Number(want))throw Error(JSON.stringify({from,mid,to,receipt,live,want,first,second}));
    }
  }
  if(Object.keys(witnesses).length!==mutants.length||!releases||!retained)throw Error("vacuous model");
  return {classification:"MODEL_ONLY",paths:paths.length,checks,releases,retained,compositions,violations:0,mutants:witnesses};
}
console.log(JSON.stringify(verifyScopeIdentityCuts(), null, 2));
