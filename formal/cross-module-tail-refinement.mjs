// Abstract cross-module tail-transfer refinement. No compiler execution claim.
function tailRefinement(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const domains=[0,1]; // abstract return tags: integer and boolean
 const options=domains.flatMap(type=>[false,true].map(cleanup=>({type,cleanup})));
 function validate(chain,edges){return edges.every((e,i)=>e===chain[i+1].type)}
 function reference(chain,edges,actual){
  if(!validate(chain,edges))return {status:"link",trace:[]};
  const trace=[];
  function go(i){
   trace.push("enter:"+i);
   let ok=i+1===chain.length?true:go(i+1);
   if(ok)ok=actual===chain[i].type;
   if(chain[i].cleanup)trace.push("cleanup:"+i);
   return ok;
  }
  return {status:go(0)?"ok":"type",trace};
 }
 function candidate(chain,edges,actual,mutation="none",recordTrace=true){
  if(mutation!=="unchecked-link"&&!validate(chain,edges))return {status:"link",trace:[],peak:0};
  const trace=[],frames=[];
  let peak=1;
  for(let i=0;i<chain.length;i++){
   if(recordTrace)trace.push("enter:"+i);
   const next=chain[i+1];
   // Only erase a caller return check when identical to the next return check;
   // keep an observable cleanup or a distinct type contract.
   if(!next||mutation==="retain-all"||
      (chain[i].cleanup&&mutation!=="skip-cleanup")||
      (chain[i].type!==next.type&&mutation!=="erase-type")){
    frames.push(i);
    peak=Math.max(peak,frames.length+(next?1:0));
   }
  }
  let ok=true;
  while(frames.length){
   const i=frames.pop();
   if(ok)ok=actual===chain[i].type;
   if(recordTrace&&chain[i].cleanup)trace.push("cleanup:"+i);
  }
  return {status:ok?"ok":"type",trace,peak};
 }
 let cases=0,valid=0,invalid=0;
 const killed=new Set();
 function check(chain){
  const edgeCount=chain.length-1;
  for(let mask=0;mask<2**edgeCount;mask++){
   const edges=Array.from({length:edgeCount},(_,i)=>(mask>>i)&1);
   for(const actual of domains){
    const expected=reference(chain,edges,actual),got=candidate(chain,edges,actual);
    const same=(a,b)=>a.status===b.status&&JSON.stringify(a.trace)===JSON.stringify(b.trace);
    assert(same(expected,got),"refinement mismatch");
    cases++;if(expected.status==="link")invalid++;else valid++;
    for(const m of ["unchecked-link","skip-cleanup","erase-type"]){
     if(!same(expected,candidate(chain,edges,actual,m)))killed.add(m);
    }
    if(expected.status!=="link"){
     const barriers=chain.slice(0,-1).filter((f,i)=>f.cleanup||f.type!==chain[i+1].type).length;
     assert(got.peak<=1+barriers,"frame bound");
    }
   }
  }
 }
 function enumerate(prefix,n){
  if(!n){check(prefix);return}
  for(const f of options)enumerate([...prefix,f],n-1);
 }
 for(let n=1;n<=5;n++)enumerate([],n);
 const depth=1000000;
 // Exercise the same candidate evaluator and frame-retention mutation.
 // Inputs are prebuilt host model data, not guest frames or memory measurements.
 const chain=Array(depth+1).fill({type:0,cleanup:false});
 const edges=Array(depth).fill(0);
 const deep=candidate(chain,edges,0,"none",false);
 const mutant=candidate(chain,edges,0,"retain-all",false);
 assert(deep.status==="ok"&&deep.peak===1,"deep frame bound");
 assert(mutant.status==="ok"&&mutant.peak===depth+1,"retention control");
 killed.add("retain-all");
 assert(killed.size===4,"mutation controls");
 return {cases,valid,invalid,depth,peak:deep.peak,mutantPeak:mutant.peak,mutations:[...killed].sort()};
}
console.log(JSON.stringify(tailRefinement()));
