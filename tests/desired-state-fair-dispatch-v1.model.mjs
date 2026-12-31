// Fair dispatch under arbitrary eligible masks; bounded regression plus analytic rank argument in docs.
// No liveness claim without recurring service opportunities; no actor or guest execution.
function verifyFairDispatch(mutant="none"){
 const assert=(b,m)=>{if(!b)throw Error(m)};
 let cases=0,selected=0,rankDrops=0,maxDistance=0,wrapped=0;
 const choose=(n,c,mask)=>{
   for(let j=0;j<(mutant==="omit_last"?n-1:n);j++){
     const k=((mutant==="fixed_priority"?0:c)+j)%n;
     if(mask&(1<<k))return [k,mutant==="reset_cursor"?0:(k+1)%n];
   }
   return null;
 };
 for(let n=1;n<=8;n++)for(let c=0;c<n;c++)for(let target=0;target<n;target++)for(let mask=1;mask<(1<<n);mask++){
   if(!(mask&(1<<target)))continue;
   cases++;
   const rank=(target-c+n)%n;
   maxDistance=Math.max(maxDistance,rank);
   const step=choose(n,c,mask);
   assert(step!==null,"continuously eligible key not served");
   const [k,next]=step;
   assert(k>=0&&k<n&&(mask&(1<<k)),"ineligible dispatch");
   if(k===target){selected++;continue;}
   const after=(target-next+n)%n;
   assert(after<rank,"fairness rank did not decrease");
   if(k<c)wrapped++;
   rankDrops++;
 }
 assert(selected&&rankDrops&&wrapped&&maxDistance===7,"vacuous");
 return {cases,selected,rankDrops,maxDistance,wrapped};
}
const result=verifyFairDispatch();
for(const [m,w] of Object.entries({"omit_last":"continuously eligible key not served","fixed_priority":"fairness rank did not decrease","reset_cursor":"fairness rank did not decrease"})){let detected=false;try{verifyFairDispatch(m)}catch(e){if(e.message!==w)throw e;detected=true;console.log(m+": "+e.message)}if(!detected)throw Error("surviving mutant "+m);}
console.log(JSON.stringify(result));
