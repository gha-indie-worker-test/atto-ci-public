// Narrow, independently authored finite admission/snapshot reference; not actual runtime or OS placement.
function verify(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const admit=(s,w,mutant="")=>s.phase==="live"&&s.active<s.cap&&w.healthy&&(mutant==="domain"||w.domain===s.domain)&&(mutant==="generation"||w.generation===s.generation)&&(mutant==="pin"||s.pin===null||s.pin===w.id);
 const snapshot=(s,mutant="")=>({active:s.active, samples:s.active?Array.from({length:Math.min(s.active,2)},(_,i)=>i):mutant==="history"&&s.last!==null?[s.last]:[],truncated:s.active>2,last:s.last});
 let states=0, checks=0; const defects={domain:0,generation:0,pin:0,history:0};
 for(const phase of ["live","sealed","retired"])for(const cap of [1,2,3])for(let active=0;active<=cap;active++)for(const domain of [0,1])for(const generation of [0,1])for(const pin of [null,0,1])for(const last of [null,0,1]){
   if(phase==="retired"&&active)continue;
   const s={phase,cap,active,domain,generation,pin,last};states++;
   const snap=snapshot(s);
   assert(snap.samples.length===Math.min(active,2),"snapshot length");
   assert(snap.truncated===(active>2),"truncation");
   assert(snap.last===last,"history preserved");
   checks+=3;
   if(snapshot(s,"history").samples.length!==Math.min(active,2))defects.history++;
   for(const id of [0,1])for(const wd of [0,1])for(const wg of [0,1])for(const healthy of [false,true]){
     const w={id,domain:wd,generation:wg,healthy};
     const expected=phase==="live"&&active<cap&&healthy&&domain===wd&&generation===wg&&(pin===null||pin===id);
     assert(admit(s,w)===expected,"admission mismatch");checks++;
     for(const m of ["domain","generation","pin"])if(admit(s,w,m)!==expected)defects[m]++;
   }
 }
 for(const n of Object.values(defects))assert(n>0,"undetected defect");
 return {states,checks,defects};
}
console.log(JSON.stringify(verify()));
