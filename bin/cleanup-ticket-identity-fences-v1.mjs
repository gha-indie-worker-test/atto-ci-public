// SOURCE_FREE_MODEL_ONLY: finite exact-ticket admission and quiescence oracle.
function qualify(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 const fields=["actor","slot","generation","code","domain","pin"];
 const ident=(slot,generation,pin)=>({actor:1,slot,generation,code:1,domain:1,pin});
 const same=(a,b,omit)=>fields.every(f=>f===omit||a[f]===b[f]);
 const copy=x=>JSON.parse(JSON.stringify(x));
 const fresh=g=>({g,phase:"live",pins:[0,0]}); // 0 unissued, 1 outstanding, 2 consumed
 const start=[fresh(1),fresh(1)];
 const key=JSON.stringify;
 function ack(s,slot,t,mut){
   const c=s[slot]; if(c.phase==="free")return false;
   // A ticket is matched against an actual outstanding record, not just its claimed ordinal.
   const p=c.pins.findIndex((v,i)=>(v===1||(mut==="replay"&&v===2))&&same(ident(slot,c.g,i),t,mut));
   if(p<0)return false;
   c.pins[p]=2;return true;
 }
 function verify(mut){
   const q=[start], seen=new Set([key(start)]);let edges=0,requests=0,accepted=0,denied=0,reuses=0,retained=0;
   const push=t=>{edges++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t)}};
   for(let k=0;k<q.length;k++){
     const s=q[k];
     for(let slot=0;slot<2;slot++){
       const c=s[slot];
       check(c.phase!=="free"||!c.pins.includes(1),"release with outstanding pin");
       if(c.phase==="retired"&&c.pins.includes(1))retained++;
       if(c.phase==="live"){
         for(let p=0;p<2;p++)if(c.pins[p]===0){const t=copy(s);t[slot].pins[p]=1;push(t)}
         const t=copy(s);t[slot].phase="retired";push(t);
       }
       if(c.phase==="retired"&&(!c.pins.includes(1)||mut==="early_release")){
         const t=copy(s);t[slot].phase="free";check(!t[slot].pins.includes(1),"release with outstanding pin");push(t);
       }
       if(c.phase==="free"&&c.g===1){const t=copy(s);t[slot]=fresh(2);reuses++;push(t)}
       // Enumerate all field combinations, including stale/future and foreign identities.
       for(const actor of [1,2])for(const source of [0,1])for(const generation of [0,1,2,3])
       for(const code of [1,2])for(const domain of [1,2])for(const pin of [0,1,2]){
         const ticket={actor,slot:source,generation,code,domain,pin};
         const t=copy(s);const got=ack(t,slot,ticket,mut);
         const expected=c.phase!=="free"&&actor===1&&source===slot&&generation===c.g&&code===1&&domain===1&&pin<2&&c.pins[pin]===1;
         requests++;check(got===expected,"incorrect ticket admission");
         if(got){accepted++;check(t[slot].pins[pin]===2&&key(t[1-slot])===key(s[1-slot]),"wrong pin mutation");push(t)}
         else{denied++;check(key(t)===key(s),"denial mutated state")}
       }
     }
   }
   return {states:seen.size,edges,requests,accepted,denied,reuses,retained};
 }
 const base=verify(null);check(Object.values(base).every(v=>v>0),"vacuous exploration");
 const mutants={};for(const m of [...fields,"replay","early_release"]){try{verify(m)}catch(e){mutants[m]=e.message}check(mutants[m],"surviving mutant: "+m)}
 return {base,mutants};
}
console.log(JSON.stringify(qualify(), null, 2));
