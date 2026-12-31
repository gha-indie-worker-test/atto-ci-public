// Finite scheduler policy rank reference. Source-free; not guest evidence.
function verifyRoundRobin(maxSlots=8){
  const check=(condition,message)=>{if(!condition)throw new Error(message)};
  const distance=(from,to,n)=>(to-from+n)%n;
  function choose(mask,cursor,n,policy){
    if(policy==="ineligible")return cursor;
    if(policy==="fixed-lowest")cursor=0;
    for(let d=0;d<n;d++){const slot=(cursor+d)%n;if(mask&(1<<slot))return slot}
    return -1;
  }
  function explore(policy){
    let decisions=0,misses=0,serviced=0,idle=0;
    for(let n=1;n<=maxSlots;n++)for(let cursor=0;cursor<n;cursor++)for(let mask=0;mask<(1<<n);mask++){
      const selected=choose(mask,cursor,n,policy);
      if(mask===0){idle++;if(selected!==-1)return {fault:"fabricated idle dispatch",n,cursor,mask,selected};continue}
      if(selected<0||selected>=n||!(mask&(1<<selected)))return {fault:"ineligible dispatch",n,cursor,mask,selected};
      decisions++;
      const next=policy==="no-advance"?cursor:(selected+1)%n;
      for(let subject=0;subject<n;subject++){
        if(!(mask&(1<<subject)))continue;
        if(selected===subject){serviced++;continue}
        misses++;
        const before=distance(cursor,subject,n),after=distance(next,subject,n);
        if(!(after<before))return {fault:"persistent eligible subject did not approach service",n,cursor,mask,selected,subject,before,after};
      }
    }
    return {decisions,misses,serviced,idle};
  }
  const baseline=explore("round-robin");
  check(!baseline.fault,"baseline failed");
  const mutants={};
  for(const policy of ["ineligible","no-advance","fixed-lowest"]){
    mutants[policy]=explore(policy);
    check(!!mutants[policy].fault,"mutation survived: "+policy);
  }
  // This is a decision-count rank under stable slot identity, a persistent eligible
  // subject, and a successful atomic dispatch per decision. It is not elapsed-time
  // fairness, a proof of concurrent claims, or an EDF/work-stealing guarantee.
  return {maxSlots,baseline,mutants};
}
const result = verifyRoundRobin();
console.log(JSON.stringify(result, null, 2));
