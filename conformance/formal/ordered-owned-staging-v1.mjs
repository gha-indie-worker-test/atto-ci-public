// Executable bounded reference model for ordered owned operand staging.
function verifyOwnedStaging() {
  function* permutations(a) {
    if (!a.length) { yield []; return; }
    for (let i=0;i<a.length;i++) for (const p of permutations(a.filter((_,j)=>i!==j))) yield [a[i],...p];
  }
  function run(widths, order, failure, mutant) {
    const trace=[], live=new Set(), sent=[], dropped=[];
    let failed=false;
    for(let i=0;i<widths.length;i++){
      if(mutant==="skip-empty"&&widths[i]===0)continue;
      trace.push(i);
      const limit=failure&&failure.i===i?failure.k:widths[i];
      for(let j=0;j<limit;j++)live.add(`${i}:${j}`);
      if(failure&&failure.i===i){failed=true;break;}
    }
    if(failed){
      for(const id of [...live].reverse()){
        if(mutant==="leak-partial"&&id.startsWith(`${failure.i}:`))continue;
        live.delete(id);dropped.push(id);
      }
    }else{
      for(const i of order)for(let j=0;j<widths[i];j++){
        const id=`${i}:${j}`;
        if(!live.delete(id))throw Error("transfer without ownership");
        sent.push(id);
      }
    }
    return {trace,sent,dropped,live:live.size,failed};
  }
  let checked=0,success=0,failed=0,emptyMutants=0,cleanupMutants=0;
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function check(widths){
    const ids=widths.flatMap((w,i)=>Array.from({length:w},(_,j)=>`${i}:${j}`));
    const failures=[null,...widths.flatMap((w,i)=>Array.from({length:w+1},(_,k)=>({i,k})))];
    for(const order of permutations(widths.map((_,i)=>i)))for(const failure of failures){
      const r=run(widths,order,failure,null);
      const expectedTrace=widths.map((_,i)=>i).filter(i=>!failure||i<=failure.i);
      const expectedOwned=ids.filter(id=>{if(!failure)return true;const [i,j]=id.split(":").map(Number);return i<failure.i||i===failure.i&&j<failure.k;});
      const expectedSent=failure?[]:order.flatMap(i=>ids.filter(id=>id.startsWith(`${i}:`)));
      if(!eq(r.trace,expectedTrace)||!eq(r.sent,expectedSent)||!eq(r.dropped.slice().sort(),failure?expectedOwned.slice().sort():[])||r.live!==0||r.failed!==!!failure)throw Error(JSON.stringify({widths,order,failure,r}));
      checked++;
      if(failure)failed++;else success++;
      // Test each defect only on cases where it is well-defined.
      if(!failure&&widths.includes(0)&&!eq(run(widths,order,null,"skip-empty").trace,expectedTrace))emptyMutants++;
      if(failure&&failure.k>0&&run(widths,order,failure,"leak-partial").live!==0)cleanupMutants++;
    }
    if(widths.length<5)for(let w=0;w<=2;w++)check([...widths,w]);
  }
  check([]);
  if(!emptyMutants||!cleanupMutants)throw Error("mutation control vacuous");
  return {checked,success,failed,emptyMutants,cleanupMutants,maxOperands:5,maxResourcesPerOperand:2,scope:"abstract unique-resource staging; not a compiler or borrow checker"};
}
console.log(JSON.stringify(verifyOwnedStaging()));
