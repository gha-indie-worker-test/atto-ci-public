// Independent finite oracle for typed positional SQL bindings. No SQL parser, driver or guest proof.
// Two names, two scalar kinds, nullable/nonnullable positions, explicit missing/extra/wrong values.
function verifyBindingFold() {
  const names=["a","b"], kinds=["int","text"], values=["absent","null","int","text","wrong"];
  const descriptors=names.flatMap(name=>kinds.flatMap(kind=>[false,true].map(nullable=>({name,kind,nullable}))));
  const cases=[];
  for(const a of values)for(const b of values)for(const extra of [false,true])cases.push({a,b,extra});
  const valid=(p,v)=>v===p.kind||(v==="null"&&p.nullable);
  function oracle(ps,a){
    if(a.extra)return null;
    for(const name of names){
      const uses=ps.filter(p=>p.name===name);
      if(!uses.length){if(a[name]!=="absent")return null;continue;}
      if(a[name]==="absent"||uses.some(p=>p.kind!==uses[0].kind||!valid(p,a[name])))return null;
    }
    return ps.map(p=>[p.name,p.kind,a[p.name]]);
  }
  function aggregate(ps,a,mutant){
    const folded=new Map();
    for(const p of ps){
      const prev=folded.get(p.name);
      if(prev&&prev.kind!==p.kind&&mutant!=="type_conflict")return null;
      const nullable=prev?(mutant==="nullable_or"?prev.nullable||p.nullable:prev.nullable&&p.nullable):p.nullable;
      folded.set(p.name,{kind:p.kind,nullable});
    }
    if(a.extra&&mutant!=="extra_arg")return null;
    for(const name of names){
      const p=folded.get(name),v=a[name];
      if(!p){if(v!=="absent"&&mutant!=="unused_arg")return null;continue;}
      if(v==="absent"&&mutant!=="missing_arg")return null;
      if(!valid(p,v)&&!(mutant==="missing_arg"&&v==="absent")&&mutant!=="wrong_type")return null;
    }
    const positions=mutant==="dedup"?[...folded].map(([name,p])=>({name,...p})):mutant==="reverse"?[...ps].reverse():ps;
    return positions.map(p=>[p.name,p.kind,a[p.name]]);
  }
  const mutants=["type_conflict","nullable_or","extra_arg","unused_arg","missing_arg","wrong_type","dedup","reverse"];
  const killed={};
  let checked=0,accepted=0,rejected=0,repeated=0,zero=0,nullable=0;
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function visit(ps,remaining){
    for(const a of cases){
      const expected=oracle(ps,a),actual=aggregate(ps,a,"none");
      if(!eq(expected,actual))throw Error("fold disagrees with independent positional oracle");
      checked++;
      if(expected===null)rejected++;else{
        accepted++;
        if(!ps.length)zero++;
        if(new Set(ps.map(p=>p.name)).size<ps.length)repeated++;
        if(expected.some(x=>x[2]==="null"))nullable++;
      }
      for(const m of mutants)if(!killed[m]&&!eq(expected,aggregate(ps,a,m)))killed[m]={positions:ps,args:a};
    }
    if(remaining)for(const p of descriptors)visit([...ps,p],remaining-1);
  }
  visit([],4);
  if(!accepted||!rejected||!repeated||!zero||!nullable||mutants.some(m=>!killed[m]))throw Error("vacuous or surviving mutant");
  return {scope:"BOUNDED_ABSTRACT_ONLY",maxPositions:4,checked,accepted,rejected,repeated,zero,nullable,mutantsKilled:Object.keys(killed).length,witnesses:killed};
}
console.log(JSON.stringify(verifyBindingFold()));
