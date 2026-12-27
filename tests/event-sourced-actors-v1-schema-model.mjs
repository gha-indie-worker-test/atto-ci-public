// Host-side finite-domain checks; not compiled guests or cryptographic proof.
function verifySchemaEvolution(){
 const fail=(message)=>{throw Error(message);};
 const decode=(version,raw,mutant)=>{
   if(!Number.isSafeInteger(raw))return null;
   if(version===1&&Math.abs(raw)<=1000)return raw;
   if(version===2&&Math.abs(raw)<=1000000&&(raw%1000===0||mutant==="lossy"))return Math.trunc(raw/1000);
   if(mutant==="unknown"&&version!==1&&version!==2)return raw;
   return null;
 };
 const allowedV2=new Map(Array.from({length:2001},(_,i)=>[(i-1000)*1000,i-1000]));
 let inputs=0,accepted=0;
 for(let raw=-1000001;raw<=1000001;raw++){
   const want=allowedV2.has(raw)?allowedV2.get(raw):null;
   const got=decode(2,raw);if(got!==want)fail("v2 "+raw);
   inputs++;if(got!==null)accepted++;
 }
 for(const version of [1,0,3,99])for(let raw=-1002;raw<=1002;raw++){
   const want=version===1&&raw>=-1000&&raw<=1000?raw:null;
   if(decode(version,raw)!==want)fail("version/raw");inputs++;if(want!==null)accepted++;
 }
 const forms=[[1,-1],[1,0],[1,1],[2,-1000],[2,0],[2,1000]];
 const histories=[[]];for(let depth=1;depth<=3;depth++)for(const h of histories.filter(h=>h.length===depth-1))for(const form of forms)histories.push([...h,form]);
 const key=JSON.stringify;
 const rawIdentity=h=>key(h);
 const replay=(h,m)=>h.reduce((sum,[v,r])=>sum+(m==="wrongScale"&&v===2?r:decode(v,r)),0);
 let cuts=0,pairs=0;
 for(const h of histories){
   const oracle=h.reduce((sum,[v,r])=>sum+(v===1?r:allowedV2.get(r)),0);
   if(replay(h)!==oracle)fail("replay");
   for(let cut=0;cut<=h.length;cut++){if(replay(h.slice(0,cut))+replay(h.slice(cut))!==oracle)fail("cut");cuts++;}
   for(const other of histories){
     const equal=h.length===other.length&&h.every((e,i)=>e[0]===other[i][0]&&e[1]===other[i][1]);
     if((rawIdentity(h)===rawIdentity(other))!==equal)fail("identity");pairs++;
   }
 }
 const controls={
  lossy:decode(2,1001,"lossy")!==null,
  unknown:decode(99,1,"unknown")!==null,
  wrongScale:replay([[2,1000]],"wrongScale")!==1,
  normalizedRetry:key([[1,1]].map(([v,r])=>decode(v,r)))===key([[2,1000]].map(([v,r])=>decode(v,r)))&&rawIdentity([[1,1]])!==rawIdentity([[2,1000]]),
  unorderedRetry:key([[1,1],[1,0]].sort())===key([[1,0],[1,1]].sort())&&rawIdentity([[1,1],[1,0]])!==rawIdentity([[1,0],[1,1]])
 };
 if(Object.values(controls).some(v=>!v))fail("control missed");
 return {inputs,accepted,histories:histories.length,cuts,pairs,controls,bounds:"integer payload enumeration and all histories length <=3 of 6 encodings; no cryptographic or implementation refinement proof"};
}
console.log(JSON.stringify(verifySchemaEvolution(),null,2));
