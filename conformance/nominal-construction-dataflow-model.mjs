// Two-field exhaustive reference model for constructor CFG may/must transfer.
// No loops, correlation-sensitive predicates, actual compiler integration, or effects.
// Run: node conformance/nominal-construction-dataflow-model.mjs
function verifyInitDataflow(){
  // Exhaustive finite powerset of two-field concrete initialization masks.
  // Empty path set denotes unreachable. All operations are checked on EVERY path.
  const full=3;
  const sets=Array.from({length:16},(_,s)=>Array.from({length:4},(_,i)=>i).filter(i=>s&(1<<i)));
  function abs(paths){
    return paths.length?{reachable:true,must:paths.reduce((a,b)=>a&b,full),may:paths.reduce((a,b)=>a|b,0)}:{reachable:false,must:0,may:0};
  }
  function join(a,b,mutant){
    if(!a.reachable)return b;
    if(!b.reachable)return a;
    return {reachable:true,must:mutant==="must-union"?a.must|b.must:a.must&b.must,may:mutant==="may-intersection"?a.may&b.may:a.may|b.may};
  }
  const eq=(a,b)=>a.reachable===b.reachable&&a.must===b.must&&a.may===b.may;
  const ops=["write0","write1","read0","read1","return","fail"];
  function concrete(paths,op){
    if(op==="fail")return {ok:true,paths:[]};
    const bit=op.endsWith("0")?1:2;
    const ok=paths.every(m=>op==="return"?m===full:op.startsWith("read")?(m&bit)!==0:(m&bit)===0);
    return {ok,paths:ok?(op.startsWith("write")?paths.map(m=>m|bit):paths):[]};
  }
  function abstract(a,op,mutant){
    if(!a.reachable||op==="fail")return {ok:true,value:abs([])};
    const bit=op.endsWith("0")?1:2;
    let ok=op==="return"?a.must===full:op.startsWith("read")?((mutant==="read-may"?a.may:a.must)&bit)!==0:((mutant==="write-must"?a.must:a.may)&bit)===0;
    return {ok,value:!ok?abs([]):op.startsWith("write")?{reachable:true,must:a.must|bit,may:a.may|bit}:a};
  }
  function run(mutant){
    let joins=0,transfers=0,accepted=0,rejected=0;
    for(const a of sets)for(const b of sets){
      joins++;const paths=[...new Set([...a,...b])],j=join(abs(a),abs(b),mutant);
      if(!eq(j,abs(paths)))return {error:"join",a,b};
      for(const op of ops){
        transfers++;const c=concrete(paths,op),v=abstract(j,op,mutant);
        if(c.ok!==v.ok||!eq(abs(c.paths),v.value))return {error:"transfer",a,b,op,concrete:c,abstract:v};
        if(c.ok)accepted++;else rejected++;
      }
    }
    return {joins,transfers,accepted,rejected};
  }
  const baseline=run("");if(baseline.error||!baseline.accepted||!baseline.rejected)throw Error("baseline");
  const mutants={};for(const m of ["must-union","may-intersection","read-may","write-must"]){const v=run(m);if(!v.error)throw Error("surviving mutant "+m);mutants[m]=v;}
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyInitDataflow(), null, 2));
