// Bounded ordered argument evaluation and permutation binding reference.
// No production compiler or effect system certification.
const report = (function checkArgumentBinding(){
 const perms=a=>a.length===0?[[]]:a.flatMap((v,i)=>perms(a.filter((_,j)=>i!==j)).map(p=>[v,...p]));
 const values=[-2,0,3,"trap"];
 const assignments=n=>n===0?[[]]:values.flatMap(v=>assignments(n-1).map(rest=>[v,...rest]));
 function reference(order,args){
  const slots=Array(order.length).fill(null),trace=[];
  for(let i=0;i<args.length;i++){trace.push(i);if(args[i]==="trap")return {trace,trap:i,slots:null};slots[order[i]]=args[i];}
  return {trace,trap:null,slots};
 }
 function lower(order,args,mut=""){
  const slots=Array(order.length).fill(null),trace=[],tmp=[];
  let indices=order.map((_,i)=>i);
  if(mut==="parameter-order")indices.sort((a,b)=>order[a]-order[b]);
  for(const i of indices){trace.push(i);if(args[i]==="trap"){
   if(mut==="continue-after-trap")continue;
   return {trace,trap:i,slots:null};
  }tmp[i]=args[i];if(mut==="double-evaluation")trace.push(i);}
  for(let i=0;i<order.length;i++)slots[mut==="positional-bind"?i:order[i]]=tmp[i];
  return {trace,trap:null,slots};
 }
 const mutations=new Map(["parameter-order","positional-bind","double-evaluation","continue-after-trap"].map(x=>[x,null]));
 let cases=0,successes=0,traps=0;const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(let n=0;n<=5;n++)for(const order of perms(Array.from({length:n},(_,i)=>i)))for(const args of assignments(n)){
  const expected=reference(order,args);if(!eq(expected,lower(order,args)))throw Error("refinement mismatch");
  cases++;if(expected.trap===null)successes++;else traps++;
  for(const [m,c] of mutations)if(c===null&&!eq(expected,lower(order,args,m)))mutations.set(m,{order,args,expected,actual:lower(order,args,m)});
 }
 if([...mutations.values()].some(c=>c===null))throw Error("undetected mutation");
 // Independently enumerate malformed binding descriptors. Admission must
 // be complete before any modeled argument evaluation takes place.
 function admit(n,order){
  if(order.length!==n)return false;
  const seen=new Set();
  for(const slot of order){
   if(!Number.isInteger(slot)||slot<0||slot>=n||seen.has(slot))return false;
   seen.add(slot);
  }
  return true;
 }
 let descriptors=0,validDescriptors=0,invalidDescriptors=0;
 for(let n=0;n<=4;n++){
  const alphabet=Array.from({length:n+2},(_,i)=>i-1);
  const enumerate=(prefix,length)=>{
   if(prefix.length===length){
    const expected=length===n&&Array.from({length:n},(_,i)=>i).every(i=>prefix.filter(v=>v===i).length===1);
    if(admit(n,prefix)!==expected)throw Error("binding admission mismatch");
    descriptors++;if(expected)validDescriptors++;else invalidDescriptors++;
    return;
   }
   for(const slot of alphabet)enumerate([...prefix,slot],length);
  };
  for(let length=0;length<=n+1;length++)enumerate([],length);
 }
 return {cases,successes,traps,descriptors,validDescriptors,invalidDescriptors,mutations:[...mutations].map(([rule,counterexample])=>({rule,counterexample}))};
})();
console.log(JSON.stringify(report,null,2));
