// Bounded single-address, single-handle-slot reference. No cross-heap authority, concurrency or raw ABA proof.
function verifyMixedHandleRelease(){
 const max=3;
 const actions=["allocRaw","allocHandle","freeRaw",...Array.from({length:max},(_,i)=>"freeHandle"+(i+1)),...Array.from({length:max},(_,i)=>"resolve"+(i+1))];
 const mutants=["rawFreesHandle","ignoreGeneration","wrapGeneration","retainHandle","allocateOverLive","rawResolve"];
 const counts=Object.fromEntries(mutants.map(m=>[m,0]));
 const positive=Object.fromEntries(actions.map(a=>[a,0]));
 // kind: 0 free, 1 raw, 2 handle-owned; generation zero is quarantine.
 function step(s,a,m=""){
   let [kind,gen,live]=s,ok=false;
   const token=Number(a.slice(-1));
   if(a==="allocRaw"&&(kind===0||m==="allocateOverLive")){kind=1;ok=true;}
   else if(a==="allocHandle"&&kind===0&&gen>0&&!live){kind=2;live=true;ok=true;}
   else if(a==="freeRaw"&&(kind===1||(m==="rawFreesHandle"&&kind===2))){kind=0;ok=true;}
   else if(a.startsWith("freeHandle")&&live&&kind===2&&(token===gen||m==="ignoreGeneration")){
     kind=0;if(m!=="retainHandle")live=false;
     gen=gen===max?(m==="wrapGeneration"?1:0):gen+1;ok=true;
   }
   else if(a.startsWith("resolve")&&((live&&kind===2&&token===gen)||(m==="rawResolve"&&kind===1&&token===gen)))ok=true;
   return {ok,s:[kind,gen,live]};
 }
 // Independent product specification, explicit storage owner and slot state.
 function oracle(s,a){
   const [k,g,l]=s,owner=["free","offset","handle"][k];
   let next=s,ok=false;const token=Number(a.slice(-1));
   switch(a){
    case "allocRaw":if(owner==="free"){next=[1,g,l];ok=true;}break;
    case "allocHandle":if(owner==="free"&&g!==0){next=[2,g,true];ok=true;}break;
    case "freeRaw":if(owner==="offset"){next=[0,g,false];ok=true;}break;
    default:
      if(owner==="handle"&&l&&g===token){
        if(a.startsWith("freeHandle")){next=[0,g<max?g+1:0,false];ok=true;}
        else if(a.startsWith("resolve"))ok=true;
      }
   }
   return {ok,s:next};
 }
 const key=x=>JSON.stringify(x);
 const invariant=([k,g,l])=>l===(k===2)&&g>=0&&g<=max&&(!l||g>0);
 const queue=[[0,1,false]],seen=new Set(queue.map(key));let checks=0;
 for(let i=0;i<queue.length;i++)for(const a of actions){
   const s=queue[i],result=step(s,a),expected=oracle(s,a);checks++;
   if(!invariant(result.s)||key(result)!==key(expected))throw Error("reference mismatch "+key(s)+" "+a);
   if(result.ok)positive[a]++;
   const k=key(result.s);if(!seen.has(k)){seen.add(k);queue.push(result.s);}
   for(const m of mutants){const v=step(s,a,m);if(!invariant(v.s)||key(v)!==key(expected))counts[m]++;}
 }
 if(Object.values(counts).some(n=>n===0)||Object.values(positive).some(n=>n===0))throw Error("non-vacuity failed");
 return {states:seen.size,checks,positive,mutants:counts};
}
console.log(JSON.stringify(verifyMixedHandleRelease()));
