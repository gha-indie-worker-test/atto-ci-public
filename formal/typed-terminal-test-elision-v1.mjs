function proveTerminalTestElision(){
  // Scalar finite reference: three nominal variants or two Boolean values.
  // Guards are abstract literal true/false or absent. A fallback is -1.
  // Every admitted branch has exact int type, represented by its arm index.
  // This checks selection and subject evaluation count, not compiler IR.
  let sequences=0,admitted=0,observations=0,unselectedGuard=0;
  const mutantCounts={guardCoverage:0,repeatSubject:0,dropGuard:0,earlyLast:0};
  for(const domain of [2,3]){
    const atoms=[{label:-1,guard:null}];
    for(let label=0;label<domain;label++)for(const guard of [null,false,true])atoms.push({label,guard});
    function valid(arms,mutant=false){
      let covered=new Set(),complete=false;
      for(const a of arms){
        if(complete)return false;
        if(a.label===-1){complete=true;continue;}
        if(covered.has(a.label))return false;
        if(a.guard===null||(mutant&&a.guard===true))covered.add(a.label);
        if(covered.size===domain)complete=true;
      }
      return complete;
    }
    function ref(arms,v){
      for(let i=0;i<arms.length;i++){const a=arms[i];if((a.label===-1||a.label===v)&&a.guard!==false)return i;}
      return -1;
    }
    function lower(arms,v,mutation=""){
      let reads=1;
      for(let i=0;i<arms.length-1;i++){
        const a=arms[i];
        if(mutation==="earlyLast"&&i===0)return {index:arms.length-1,reads};
        if(mutation==="repeatSubject")reads++;
        if((a.label===-1||a.label===v)&&(a.guard!==false||mutation==="dropGuard"))return {index:i,reads};
      }
      return {index:arms.length-1,reads};
    }
    function visit(arms){
      sequences++;
      const ok=valid(arms);
      if(!ok&&valid(arms,true))mutantCounts.guardCoverage++;
      if(ok){
        admitted++;
        for(let v=0;v<domain;v++){
          observations++;
          const index=ref(arms,v),got=lower(arms,v);
          if(index<0||got.index!==index||got.reads!==1)throw Error("elision unsound");
          if(arms.some((a,i)=>i<index&&a.guard===false&&a.label===v))unselectedGuard++;
          for(const m of ["repeatSubject","dropGuard","earlyLast"]){
            const bad=lower(arms,v,m);
            if(bad.index!==index||bad.reads!==1)mutantCounts[m]++;
          }
        }
      }
      if(arms.length<4)for(const a of atoms)visit([...arms,a]);
    }
    visit([]);
  }
  if(!admitted||!unselectedGuard||Object.values(mutantCounts).some(n=>n===0))throw Error("vacuous check");
  return {sequences,admitted,observations,unselectedGuard,mutantCounts};
}
console.log(JSON.stringify(proveTerminalTestElision()));
