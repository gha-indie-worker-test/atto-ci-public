// Bounded host model; not a proof of native storage, scheduler or distributed authority.
function verifyActivation(){
 const MAX=3, EMAX=2;
 const init={epoch:1,stored:0,g:0,active:false,turns:0};
 const mutations=["ignoreGeneration","legacyAfterEnrollment","ignoreEpoch","allowSecondActive","skipCAS","reuseGeneration","allowRetired"];
 function authority(s,e,g,m){
  if(m!=="ignoreEpoch"&&s.epoch!==e)return false;
  if(!s.g)return g===0;
  if(m==="legacyAfterEnrollment"&&g===0)return true;
  return (s.active||m==="allowRetired")&&(s.stored===s.epoch||m==="ignoreEpoch")&&(s.g===g||m==="ignoreGeneration");
 }
 function edges(s,m="none"){
  const out=[];
  if(s.epoch<EMAX)out.push(["placement",{...s,epoch:s.epoch+1},true]);
  for(let e=1;e<=EMAX;e++)for(let g=0;g<=MAX;g++){
   const live=s.active&&s.stored===s.epoch;
   if(e===s.epoch&&(!live||m==="allowSecondActive")&&(s.g===g||m==="skipCAS")&&s.g<MAX){
    out.push(["begin",{...s,stored:e,g:m==="reuseGeneration"&&s.g?s.g:s.g+1,active:true},!live&&g===s.g]);
   }
   if(e===s.epoch&&s.stored===e&&s.g===g&&g>0)out.push(["retire",{...s,active:false},true]);
   if(s.turns<2&&authority(s,e,g,m))out.push(["turn",{...s,turns:s.turns+1},authority(s,e,g,"none")]);
  }
  return out;
 }
 function valid(s,t,op,allowed){
  return allowed&&t.g>=s.g&&t.g<=MAX&&t.epoch>=s.epoch&&t.stored<=t.epoch&&
   (op!=="begin"||t.g===s.g+1)&&
   (op!=="turn"||t.turns===s.turns+1);
 }
 let transitions=0;const q=[init],seen=new Set([JSON.stringify(init)]),witnesses=Object.fromEntries(mutations.map(m=>[m,0]));
 for(let i=0;i<q.length;i++){
  const s=q[i];
  for(const [op,t,allowed] of edges(s)){if(!valid(s,t,op,allowed))throw Error(op);transitions++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t)}}
  for(const m of mutations)for(const [op,t,allowed] of edges(s,m))if(!valid(s,t,op,allowed))witnesses[m]++;
 }
 for(const m of mutations)if(!witnesses[m])throw Error("no witness "+m);
 return {states:q.length,transitions,witnesses};
}
console.log(JSON.stringify(verifyActivation(),null,2));
