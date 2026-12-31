// Bounded per-reference lexical capture layout, not whole-function admission or production compiler proof.
const result=(function captureModel(){
 const names=["a","b","c","d"];
 const sequences=(n)=>n===0?[[]]:sequences(n-1).flatMap(s=>names.map(v=>[...s,v]));
 const bodies=[0,1,2,3,4].flatMap(sequences);
 const base={a:11,b:-7,c:3,d:29},args={a:-2,b:5,c:-13,d:17};
 const mutations=new Map([["capture-shadowed",null],["capture-unused",null],["reorder-captures",null],["duplicate-capture",null],["uninitialized-capture",null],["mutable-capture",null]]);
 let checked=0,admitted=0,denied=0;
 function oracle(body,parameters,initialized,mutable){
   const slots=[];for(const name of body){if(parameters.includes(name))continue;if(!initialized.includes(name)||mutable.includes(name))return null;if(!slots.includes(name))slots.push(name);}
   return {slots,reads:body.map(n=>parameters.includes(n)?args[n]:base[n])};
 }
 function lowering(body,parameters,initialized,mutable,mutation=""){
   const used=new Set();
   for(const n of body){
     if(parameters.includes(n)&&mutation!=="capture-shadowed")continue;
     if(!initialized.includes(n)&&mutation!=="uninitialized-capture")return null;
     if(mutable.includes(n)&&mutation!=="mutable-capture")return null;
     used.add(n);
   }
   let slots=[...used];
   if(mutation==="capture-unused")slots=initialized.filter(n=>!parameters.includes(n)&&!mutable.includes(n));
   if(mutation==="reorder-captures")slots.sort();
   if(mutation==="duplicate-capture")slots=body.filter(n=>used.has(n));
   const frame=new Map(slots.map(n=>[n,base[n]]));
   for(const n of parameters)if(mutation!=="capture-shadowed"||!frame.has(n))frame.set(n,args[n]);
   return {slots,reads:body.map(n=>frame.get(n))};
 }
 const subset=m=>names.filter((_,i)=>m&(1<<i));
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(let p=0;p<16;p++)for(let i=0;i<16;i++)for(let m=0;m<16;m++){
   const parameters=subset(p),initialized=subset(i),mutable=subset(m);
   for(const body of bodies){
    const expected=oracle(body,parameters,initialized,mutable),actual=lowering(body,parameters,initialized,mutable);
    if(!eq(expected,actual))throw Error("capture layout refinement mismatch");
    checked++;if(expected)admitted++;else denied++;
    for(const [rule,c] of mutations)if(!c){const got=lowering(body,parameters,initialized,mutable,rule);if(!eq(expected,got))mutations.set(rule,{body,parameters,initialized,mutable,expected,got});}
   }
 }
 if([...mutations.values()].some(c=>!c))throw Error("undetected mutation");
 return {checked,admitted,denied,mutations:[...mutations].map(([rule,counterexample])=>({rule,counterexample}))};
})();
console.log(JSON.stringify(result,null,2));
