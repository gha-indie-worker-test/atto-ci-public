// Bounded AOT arena and ownership-plan model. Run with Node 22.
function verifyArenaLayout() {
  const MAX=(1n<<64n)-1n;
  const capSet=[0n,1n,7n,8n,15n,16n,31n,32n,63n,64n,MAX-16n,MAX-1n,MAX];
  const offsets=[0n,1n,7n,8n,9n,15n,16n,17n,31n,32n,63n,64n,MAX-16n,MAX-15n,MAX-7n,MAX-1n,MAX];
  const sizes=[0n,1n,7n,8n,9n,15n,16n,17n,31n,32n,MAX-15n,MAX];
  const alignments=[1n,2n,4n,8n,16n,32n,64n];
  function oracle(cursor,size,cap,align) {
    if(cursor<0n||size<0n||cap<0n||cap>MAX||cursor>cap||size>MAX)return null;
    let start=cursor;
    while(start%align!==0n)start++;
    if(start+size>cap)return null;
    return [start,start+size];
  }
  function checked(cursor,size,cap,align,mutant=false) {
    if(cursor<0n||size<0n||cap<0n||cap>MAX||cursor>cap||size>MAX)return null;
    const padding=(align-cursor%align)%align;
    if(!mutant&&padding>cap-cursor)return null;
    const start=mutant?(cursor+padding)&MAX:cursor+padding;
    if(size>cap-start)return null;
    return [start,start+size];
  }
  const equal=(a,b)=>a===null||b===null?a===b:a[0]===b[0]&&a[1]===b[1];
  let layoutCases=0,accepted=0,rejected=0,overflowMutantKilled=0,sequentialCases=0;
  for(const cap of capSet)for(const cursor of offsets)for(const size of sizes)for(const align of alignments){
    const a=oracle(cursor,size,cap,align), b=checked(cursor,size,cap,align);
    if(!equal(a,b))throw Error("layout mismatch");
    layoutCases++;
    if(!b)rejected++;else{
      accepted++;
      if(b[0]<cursor||b[0]%align||b[1]>cap||b[1]-b[0]!==size)throw Error("invalid extent");
      for(const nextSize of [0n,1n,16n,MAX])for(const nextAlign of [1n,8n,16n]){
        const c=checked(b[1],nextSize,cap,nextAlign);
        if(!equal(c,oracle(b[1],nextSize,cap,nextAlign)))throw Error("second placement mismatch");
        if(c&&c[0]<b[1])throw Error("overlap");
        sequentialCases++;
      }
    }
    if(!equal(a,checked(cursor,size,cap,align,true)))overflowMutantKilled++;
  }
  // Abstract fail-stop ownership scheduling. Each initialized temporary owns
  // one unique resource. Transfer occurs only after all evaluations succeed.
  // A failing evaluation is assumed to clean its own partial construction.
  function execute(n,failAt,order,mutant=false){
    const trace=[],live=new Set();let transferred=0;
    for(let i=0;i<n;i++){
      trace.push("eval:"+i);
      if(i===failAt){
        for(let k=i-1;k>=0;k--){if(mutant&&k===0)continue;trace.push("drop:"+k);live.delete(k);}
        return {trace,live:live.size,transferred};
      }
      live.add(i);
    }
    for(const i of order){if(!live.delete(i))throw Error("double transfer");transferred++;}
    trace.push("call");return {trace,live:live.size,transferred};
  }
  function* permutations(xs){if(!xs.length){yield [];return;}for(let i=0;i<xs.length;i++)for(const p of permutations(xs.filter((_,j)=>j!==i)))yield [xs[i],...p];}
  let ownershipCases=0,cleanupMutantKilled=0;
  for(let n=0;n<=6;n++)for(const order of permutations(Array.from({length:n},(_,i)=>i)))for(let failure=-1;failure<n;failure++){
    const actual=execute(n,failure,order);
    const k=failure<0?n:failure+1;
    const expected=Array.from({length:k},(_,i)=>"eval:"+i);
    if(failure<0)expected.push("call");else for(let i=failure-1;i>=0;i--)expected.push("drop:"+i);
    if(actual.trace.join()!==expected.join()||actual.live!==0||actual.transferred!==(failure<0?n:0))throw Error("ownership mismatch");
    if(execute(n,failure,order,true).live!==0)cleanupMutantKilled++;
    ownershipCases++;
  }
  if(!overflowMutantKilled||!cleanupMutantKilled||!accepted||!rejected)throw Error("vacuous test");
  return {layoutCases,accepted,rejected,sequentialCases,overflowMutantKilled,ownershipCases,cleanupMutantKilled,scope:"bounded abstract model, not production allocator or ownership proof"};
}
console.log(JSON.stringify(verifyArenaLayout()));
