// Abstract zero-GC AOT capture refinement; no production compiler invoked.
function verify(){
 const kinds=["copy","move","borrow"],storage=["elide","stack","arena","gc","unknown"],outcomes=["success","trap","cancel"],states=["ready","moved","loaned"];
 const assert=(x,m)=>{if(!x)throw Error(m)};
 function run(c,mutant=""){
  const {kind,place,outcome,state,copyable,loanOK,escape,quota,layout,authorized}=c;
  let source=state,target=false,owner=state==="ready"?1:0,bytes=0,peak=0,cleanups=0,published=false,implicitGC=false;
  const valid=(authorized||mutant==="skip-authority")&&state==="ready"&&
   (kind!=="copy"||copyable)&&(kind!=="borrow"||(loanOK&&!escape))&&
   (place!=="elide"||kind==="copy")&&
   (["elide","stack","arena"].includes(place)||mutant==="gc-fallback")&&
   (!escape||place==="arena")&&(layout||mutant==="unchecked-layout")&&(quota||place==="elide");
  if(!valid)return {valid,source,owner,bytes,peak,cleanups,published,implicitGC,target};
  if(place==="gc"||place==="unknown")implicitGC=true;
  if(place!=="elide"){bytes=16;peak=bytes;}
  if(kind==="move"){source="moved";owner=mutant==="double-owner"?2:1;target=true;}
  if(outcome==="success"){published=true;target=true;}
  else{
    if(kind==="move"){owner--;cleanups++;}
    if(bytes&&mutant!=="leak-on-failure"){bytes=0;cleanups++;}
    target=false;
    if(mutant==="publish-on-failure")published=true;
  }
  return {valid,source,owner,bytes,peak,cleanups,published,implicitGC,target};
 }
 function properties(c,r){
  if(!r.valid)return r.source===c.state&&!r.target&&!r.published&&r.bytes===0;
  if(!c.authorized||!c.layout||r.implicitGC)return false;
  if(c.place==="elide"&&r.peak!==0)return false;
  if(c.kind==="move"&&(r.source!=="moved"||r.owner!==(c.outcome==="success"?1:0)))return false;
  if(c.kind!=="move"&&r.source!==c.state)return false;
  if(c.outcome!=="success"&&(r.published||r.target||r.bytes!==0))return false;
  return c.outcome!=="success"||r.published;
 }
 const mutants=["skip-authority","gc-fallback","unchecked-layout","double-owner","leak-on-failure","publish-on-failure"],witnesses={};let cases=0,admitted=0,checks=0;
 for(const kind of kinds)for(const place of storage)for(const outcome of outcomes)for(const state of states)for(let mask=0;mask<64;mask++){
   const [copyable,loanOK,escape,quota,layout,authorized]=Array.from({length:6},(_,i)=>Boolean(mask&(1<<i)));
   const c={kind,place,outcome,state,copyable,loanOK,escape,quota,layout,authorized};
   const r=run(c);cases++;if(r.valid)admitted++;assert(properties(c,r),"baseline invariant");checks++;
   for(const m of mutants)if(!witnesses[m]&&!properties(c,run(c,m)))witnesses[m]=c;
 }
 assert(Object.keys(witnesses).length===mutants.length,"undetected mutation");
 // Independent integer layout arithmetic, checked against a mathematical oracle.
 const MAX=255;let layouts=0;
 for(let offset=0;offset<=MAX;offset++)for(const align of [1,2,4,8,16,32,64])for(const size of [0,1,7,8,16,63,255]){
   const pad=(align-offset%align)%align;
   const valid=pad<=MAX-offset&&size<=MAX-offset-pad;
   const end=((BigInt(offset)+BigInt(align)-1n)/BigInt(align))*BigInt(align)+BigInt(size);
   assert(valid===(end<=BigInt(MAX)),"layout overflow admission");
   layouts++;
 }
 return {cases,admitted,checks,layouts,mutants:Object.keys(witnesses),scope:"ABSTRACT_ONLY_NOT_COMPILER_OR_GC_CERTIFICATION"};
}
console.log(JSON.stringify(verify(),null,2));
