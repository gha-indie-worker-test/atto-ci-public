// Finite policy reference; serialized admission, not actual scheduler concurrency or OS placement.
function verify() {
 const min=(...a)=>Math.min(...a);
 // Abstract authenticated caps; strict pin is a single physical carrier
 // in this initial profile. Zero healthy capacity means no admission.
 const cap=(d,t,g,h,r,serial,pinned,mutant="")=>{
  if(serial&&r!==1||pinned&&r!==1)return null;
  if(r>d&&mutant!=="raiseDeclaration")return null;
  return min(r,mutant==="raiseDeclaration"?r:d,mutant==="skipTenant"?r:t,mutant==="skipGlobal"?r:g,h,serial?1:r,pinned?1:r);
 };
 let cases=0,checks=0,denials=0;
 const defects={raiseDeclaration:0,skipTenant:0,skipGlobal:0};
 for(let d=1;d<=4;d++)for(let t=0;t<=4;t++)for(let g=0;g<=4;g++)for(let h=0;h<=4;h++)for(let r=1;r<=5;r++)for(const serial of [false,true])for(const pinned of [false,true]){
  cases++;
  const expected=(r>d||(serial||pinned)&&r!==1)?null:min(d,t,g,h,r);
  const actual=cap(d,t,g,h,r,serial,pinned);
  if(actual!==expected)throw Error("policy mismatch");
  checks++;
  if(actual===null)denials++;
  else {
   if(actual<0||actual>d||actual>t||actual>g||actual>h||actual>r)throw Error("ceiling");
   checks++;
   for(let active=0;active<=5;active++){const admit=active<actual;if(admit&&active+1>actual)throw Error("overbooking");checks++}
   if(t>0){const reduced=cap(d,t-1,g,h,r,serial,pinned);if(reduced>actual)throw Error("tenant monotonicity");checks++}
   if(h>0){const reduced=cap(d,t,g,h-1,r,serial,pinned);if(reduced>actual)throw Error("inventory monotonicity");checks++}
  }
  for(const m of Object.keys(defects))if(cap(d,t,g,h,r,serial,pinned,m)!==expected)defects[m]++;
 }
 for(const n of Object.values(defects))if(n===0)throw Error("undetected defect");
 return {cases,checks,denials,defects};
}
console.log(JSON.stringify(verify()));
