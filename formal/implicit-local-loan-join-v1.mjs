// Two root owners; one direct read loan and one derived read loan.
// Abstract control-flow joins only, not a CFG extractor or runtime proof.
function verifyJoin(){
  const states=[];
  for(let live=0;live<4;live++)for(let y=0;y<=2;y++)for(let z=0;z<=2;z++){
    if(y&&!(live&(1<<(y-1))))continue;
    if(z&&z!==y)continue;
    states.push({live,y,z});
  }
  const abstraction=s=>({must:s.live,ym:1<<s.y,zm:1<<s.z});
  const join=(a,b)=>({must:a.must&b.must,ym:a.ym|b.ym,zm:a.zm|b.zm});
  const same=(a,b)=>a.must===b.must&&a.ym===b.ym&&a.zm===b.zm;
  const actions=["read-y","read-z","write-A","write-B","move-A","move-B","release-y","release-z"];
  function decide(a,op,mutant=""){
    if(op==="read-y"||op==="read-z"){
      const m=op==="read-y"?a.ym:a.zm;
      return mutant==="mixed-provenance"?!(m&1):m===2||m===4;
    }
    if(op==="release-y")return !(a.ym&1)&&(mutant==="parent-before-child"||a.zm===1);
    if(op==="release-z")return !(a.zm&1);
    const root=op.endsWith("A")?1:2,bit=1<<root;
    return Boolean(a.must&(1<<(root-1)))&&!(a.ym&bit)&&!(a.zm&bit);
  }
  function oracle(paths,op){
    if(op==="read-y"||op==="read-z"){
      const slot=op==="read-y"?"y":"z";
      return paths.every(s=>s[slot]!==0&&s[slot]===paths[0][slot]);
    }
    return paths.every(s=>{
      if(op==="release-y")return s.y!==0&&s.z===0;
      if(op==="release-z")return s.z!==0;
      const root=op.endsWith("A")?1:2;
      return Boolean(s.live&(1<<(root-1)))&&s.y!==root&&s.z!==root;
    });
  }
  let pairs=0,triples=0,decisions=0,accepted=0;
  const killed=new Set();
  for(const s of states)for(const t of states){
    pairs++;
    const a=abstraction(s),b=abstraction(t),j=join(a,b);
    if(!same(j,join(b,a))||!same(join(a,a),a))throw Error("join laws");
    for(const op of actions){
      const expected=oracle([s,t],op);
      const actual=decide(j,op);
      decisions++;if(actual)accepted++;
      if(actual!==expected)throw Error("pair oracle mismatch");
      const mutants=[
        ["must-owner-union",{...j,must:a.must|b.must},""],
        ["may-loan-intersection",{...j,ym:a.ym&b.ym,zm:a.zm&b.zm},""],
        ["choose-first-predecessor",a,""],
        ["mixed-provenance",j,"mixed-provenance"],
        ["parent-before-child",j,"parent-before-child"]
      ];
      for(const [name,m,mode] of mutants)if(decide(m,op,mode)&&!expected)killed.add(name);
    }
    for(const u of states){
      triples++;
      const c=abstraction(u),k=join(j,c);
      if(!same(k,join(a,join(b,c))))throw Error("nonassociative join");
      for(const op of actions){
        const actual=decide(k,op);
        decisions++;if(actual)accepted++;
        if(actual!==oracle([s,t,u],op))throw Error("triple oracle mismatch");
      }
    }
  }
  if(killed.size!==5||accepted===0||accepted===decisions)throw Error("vacuous");
  return {states:states.length,pairs,triples,decisions,accepted,rejected:decisions-accepted,mutantsDetected:[...killed].sort()};
}
console.log(JSON.stringify(verifyJoin()));
