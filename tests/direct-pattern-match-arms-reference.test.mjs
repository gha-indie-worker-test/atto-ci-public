// HOST MODEL ONLY. Finite already-typed descriptors and ordered arms, not compiler/guest/ownership evidence.
function verifyDirectPatternArms(){
  const need=(b,m)=>{if(!b)throw Error(m)};
  const S=[["str","hi"],["str","foo"],["str","other"],["int",5],["foo",0],["some",7],["none",0],["some",0]];
  const P=[["value","str","foo"],["type","int"],["interface","Foo"]];
  // Independent truth table indexed by arm kind then subject.
  const truth=[[1,0,0,0,0,0,0,0],[0,1,0,0,0,0,0,0],[0,0,0,1,0,0,0,0],[0,0,0,0,1,0,0,0],[0,0,0,0,0,1,0,1],[0,0,0,0,0,0,1,0],[1,1,1,1,1,1,1,1]];
  const arms=Array.from({length:7},(_,k)=>[false,true].map(g=>({k,g}))).flat();
  const lists=[[]];
  for(let n=1;n<=3;n++)for(const prior of lists.filter(x=>x.length===n-1))for(const a of arms)lists.push([...prior,a]);
  const testDescriptor=(p,s)=>p[0]==="value"?s[0]===p[1]&&s[1]===p[2]:p[0]==="type"?s[0]===p[1]:p[0]==="interface"?p[1]==="Foo"&&s[0]==="foo":false;
  function execute(get,as,mut=""){
    const events=[];const s=get();let result=null, error=null;
    for(let i=0;i<as.length;i++){
      const a=as[i];events.push("reach:"+i);
      let match=false, capture=null;
      if(a.k>=1&&a.k<=3||a.k===7){
        events.push("index:"+i);if(mut==="double-index")events.push("index:"+i);
        const j=a.k===7?P.length:a.k-1;
        if(j>=P.length){if(mut==="bounds-mismatch")continue;error="bounds";break;}
        events.push("descriptor:"+i);match=testDescriptor(P[j],s);
      }else if(a.k===0)match=s[0]==="str"&&s[1]==="hi";
      else if(a.k===4){match=s[0]==="some";if(match)capture=s[1];}
      else if(a.k===5)match=s[0]==="none";
      else if(a.k===6)match=true;
      if(match||mut==="guard-on-mismatch"){
        events.push("guard:"+i);
        if(match&&(a.g||mut==="ignore-guard")){events.push("body:"+i);result={i,capture};if(mut!=="no-short-circuit")break;}
      }
    }
    return {events,result,error};
  }
  function expected(as,j){
    const events=[];let result=null,error=null;
    for(let i=0;i<as.length;i++){
      const {k,g}=as[i];events.push("reach:"+i);
      if(k===7){events.push("index:"+i);error="bounds";break;}
      if(k>=1&&k<=3)events.push("index:"+i,"descriptor:"+i);
      if(!truth[k][j])continue;
      events.push("guard:"+i);if(!g)continue;
      events.push("body:"+i);result={i,capture:k===4?S[j][1]:null};break;
    }
    return {events,result,error};
  }
  let cases=0;const mutantNames=["double-index","guard-on-mismatch","ignore-guard","no-short-circuit","bounds-mismatch"];const mutants=mutantNames.map(()=>0);
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const withBounds=[...lists,...arms.flatMap(a=>[[{k:7,g:true},a],[a,{k:7,g:true}]]),[{k:7,g:true}]];
  for(const as of withBounds)for(let j=0;j<S.length;j++){
    let reads=0;const actual=execute(()=>{reads++;return S[j]},as);const want=expected(as,j);
    need(reads===1&&eq(actual,want),"ordered trace mismatch");cases++;
    mutantNames.forEach((m,i)=>{if(!eq(execute(()=>S[j],as,m),want))mutants[i]++});
  }
  need(mutants.every(n=>n>0),"undetected mutant");
  return {subjects:S.length,armSequences:withBounds.length,cases,mutants:Object.fromEntries(mutantNames.map((m,i)=>[m,mutants[i]]))};
}
// Finite abstract proof-mode oracle, not a proof of production type intersections.
function verifyPatternAdmission(){
 const N=4,ALL=(1<<N)-1;
 const need=(b,m)=>{if(!b)throw Error(m)};
 const desc=[{name:"A",m:1},{name:"B",m:2},{name:"AB",m:3},{name:"C",m:4},{name:"D",m:8},{name:"opaque",m:null},{name:"wildcard",m:ALL}];
 const guards=["true","false","unknown"];
 const atoms=desc.flatMap(d=>guards.map(g=>({...d,g})));
 function bounds(a){const may=a.g==="false"?0:a.m??ALL;const must=a.g==="true"&&a.m!==null?a.m:0;return{may,must}}
 function admit(as,ordered,mut=""){
   let covered=0,prior=0,overlap=false,dead=false;
   for(let i=0;i<as.length;i++){
     const a=as[i],b=bounds(a), fallback=i===as.length-1&&a.name==="wildcard"&&a.g==="true";
     if(b.may===0||(b.may&~covered)===0)dead=true;
     if(!ordered&&!fallback&&(prior&b.may)!==0)overlap=true;
     prior|=b.may;covered|=mut==="opaque-coverage"?b.may:b.must;
   }
   return {dead,overlap:mut==="ignore-overlap"?false:overlap,exhaustive:covered===ALL};
 }
 // Independent pointwise oracle: enumerate possible per-subject truth values.
 function possible(a,j){
   const pattern=a.m===null?[false,true]:[Boolean(a.m&(1<<j))];
   const guard=a.g==="unknown"?[false,true]:[a.g==="true"];
   return [...new Set(pattern.flatMap(p=>guard.map(g=>p&&g)))];
 }
 function oracle(as,ordered){
   let dead=false,overlap=false,exhaustive=true;
   for(let i=0;i<as.length;i++){
     let reachable=false;const fallback=i===as.length-1&&as[i].name==="wildcard"&&as[i].g==="true";
     for(let j=0;j<N;j++){
       if(possible(as[i],j).includes(true)&&as.slice(0,i).every(a=>possible(a,j).includes(false)))reachable=true;
       if(!ordered&&!fallback&&possible(as[i],j).includes(true)&&as.slice(0,i).some(a=>possible(a,j).includes(true)))overlap=true;
     }
     if(!reachable)dead=true;
   }
   for(let j=0;j<N;j++)if(as.every(a=>possible(a,j).includes(false)))exhaustive=false;
   return {dead,overlap,exhaustive};
 }
 const lists=[[]];for(let n=1;n<=3;n++)for(const xs of lists.filter(x=>x.length===n-1))for(const a of atoms)lists.push([...xs,a]);
 let cases=0,ordinaryAccepted=0,orderedAccepted=0,opaqueCoverageMutants=0,overlapMutants=0;
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(const as of lists)for(const ordered of [false,true]){
   const a=admit(as,ordered),b=oracle(as,ordered);
   need(eq(a,b),"admission disagreement");cases++;
   if(!a.dead&&!a.overlap&&a.exhaustive){if(ordered)orderedAccepted++;else ordinaryAccepted++;}
   if(!eq(admit(as,ordered,"opaque-coverage"),b))opaqueCoverageMutants++;
   if(!eq(admit(as,ordered,"ignore-overlap"),b))overlapMutants++;
 }
 need(opaqueCoverageMutants>0&&overlapMutants>0,"mutant survived");
 return {domains:N,armSequences:lists.length,cases,ordinaryAccepted,orderedAccepted,opaqueCoverageMutants,overlapMutants};
}
console.log(JSON.stringify({...verifyDirectPatternArms(),admission:verifyPatternAdmission()}));
