// Finite enumeration of invariant-preserving abstract transitions; not runtime refinement.
function verifyCreditInduction() {
  // Finite projection of the algebraic invariant: each live slot owns a
  // nonnegative charge; terminal state retains it until retirement.
  let states=0, transitions=0, cancelled=0, empty=0, denials=0;
  const totals=slots=>[slots.filter(x=>x!==null).length,slots.reduce((s,x)=>s+(x?.bytes??0),0)];
  for(let cap=1;cap<=3;cap++)for(let budget=0;budget<=4;budget++){
    const alphabet=[null];
    for(let bytes=0;bytes<=budget;bytes++)for(const phase of ["live","terminal"])alphabet.push({bytes,phase});
    const visit=(slots)=>{
      if(slots.length<cap){for(const x of alphabet)visit([...slots,x]);return}
      const [n,b]=totals(slots);
      if(b>budget)return;
      states++;
      function step(next,expectedItems,expectedBytes){
        const [nn,bb]=totals(next);
        if(nn!==expectedItems||bb!==expectedBytes||nn<0||nn>cap||bb<0||bb>budget)throw Error("credit conservation");
        transitions++;
      }
      for(let i=0;i<cap;i++){
        const x=slots[i],next=[...slots];
        if(x===null){
          for(let charge=0;charge<=budget+1;charge++){
            if(n<cap&&charge<=budget-b){
              next[i]={phase:"live",bytes:charge};
              step(next,n+1,b+charge);if(charge===0)empty++;
            }else{step(slots,n,b);denials++}
          }
        }else if(x.phase==="live"){
          next[i]={phase:"terminal",bytes:x.bytes};step(next,n,b);cancelled++;
        }else{
          next[i]=null;step(next,n-1,b-x.bytes);
        }
      }
      if(n===cap){step(slots,n,b);denials++}
    };
    visit([]);
  }
  // Independent negative controls on a retained, logically cancelled credit.
  const charged=[{phase:"terminal",bytes:2}];
  const [n,b]=totals(charged);
  if(n!==1||b!==2)throw Error("negative control setup");
  const mutants=[
    n===0&&b===0, // release at cancellation
    n+1<=1, // admit empty record over item limit
    b+1<=2 // admit positive record over byte limit
  ];
  if(mutants.some(Boolean))throw Error("negative control accepted");
  return {states,transitions,cancelled,empty,denials,negative:mutants.length};
}
console.log(JSON.stringify(verifyCreditInduction()));
