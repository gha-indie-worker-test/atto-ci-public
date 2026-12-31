// Bounded host-only model: atomic persisted debit, trusted logical tick, one key.
function rateModel(){
 const C=3,T=5,G=2;
 const init={now:0,generation:0,record:null,oracle:C};
 const normalize=s=>s.record===null?C:Math.min(C,s.record.tokens+s.now-s.record.last);
 const key=s=>JSON.stringify(s);
 const assert=(x,m)=>{if(!x)throw Error(m)};
 function next(s,mut="none"){
   const out=[];
   const add=(op,t)=>out.push([op,t]);
   const b=normalize(s);
   if(s.now<T)add("tick",{...s,now:s.now+1,oracle:Math.min(C,s.oracle+1)});
   for(let g=0;g<=G;g++)for(let cost=1;cost<=C+1;cost++){
     const allowed=(g===s.generation||mut==="stale")&&cost<=b;
     if(allowed)add(`take:${g}:${cost}`,{...s,record:{tokens:b-cost,last:s.now},oracle:g===s.generation&&cost<=s.oracle?s.oracle-cost:s.oracle});
     else add(`deny:${g}:${cost}`,{...s});
   }
   if(s.generation<G){
     add("restart",{...s,generation:s.generation+1,record:mut==="restartReset"?null:s.record});
     add("migrate",{...s,generation:s.generation+1,record:mut==="migrationReset"?null:s.record});
   }
   if(s.record!==null&&(b===C||mut==="evictEarly"))add("evict",{...s,record:null});
   // A backward wall-clock reading is not a trusted time advance.
   add("rollback",{...s,record:mut==="rollbackCredit"?null:s.record});
   return out;
 }
 function invariant(s){
   return Number.isInteger(s.oracle)&&s.oracle>=0&&s.oracle<=C&&normalize(s)===s.oracle&&
   (s.record===null||(s.record.tokens>=0&&s.record.tokens<=C&&s.record.last<=s.now));
 }
 const queue=[init],seen=new Set([key(init)]);let edges=0,accepted=0,denied=0,evictions=0,transfers=0;
 const mutations=Object.fromEntries(["stale","restartReset","migrationReset","evictEarly","rollbackCredit"].map(m=>[m,0]));
 for(let i=0;i<queue.length;i++){
   const s=queue[i];assert(invariant(s),"state mismatch");
   for(const [op,t] of next(s)){
     edges++;
     assert(invariant(t),"accounting mismatch: "+op);
     if(op.startsWith("take:"))accepted++;
     if(op.startsWith("deny:"))denied++;
     if(op==="evict")evictions++;
     if(op==="restart"||op==="migrate")transfers++;
     const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
   }
   for(const m of Object.keys(mutations))for(const [,t] of next(s,m))if(!invariant(t))mutations[m]++;
 }
 for(const [m,n] of Object.entries(mutations))assert(n>0,"undetected mutation "+m);
 return {states:seen.size,transitions:edges,accepted,denied,evictions,transfers,mutationWitnesses:mutations};
}
console.log(JSON.stringify(rateModel(),null,2));
