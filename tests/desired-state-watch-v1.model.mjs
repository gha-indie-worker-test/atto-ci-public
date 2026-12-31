// Host-only bounded two-key watch model, atomic store snapshot, capacity-one queue.
// No real storage, concurrency, asynchronous apply, or compiled guest execution.
function verifyWatch(mutant="none"){
 const max=3, cap=1, key=JSON.stringify;
 // state: store revision, two values, cursor, cached values, dirty mask, queued key (-1 empty), applied values
 const initial=[0,[0,0],0,[0,0],3,-1,[0,0]], q=[initial], seen=new Set([key(initial)]);
 let transitions=0,overflows=0,gaps=0,duplicates=0,converged=0,drains=0;
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const copy=s=>[s[0],s[1].slice(),s[2],s[3].slice(),s[4],s[5],s[6].slice()];
 function sync(s){
   const t=copy(s);t[2]=s[0];t[3]=s[1].slice();
   for(let k=0;k<2;k++)if(t[3][k]!==t[6][k])t[4]|=1<<k;
   return t;
 }
 function deliver(s,rev,k,val){
   const t=copy(s);
   if(rev<=s[2]){if(mutant==="duplicate"){t[3][k]=val;t[4]|=1<<k;}return t;}
   if(rev!==s[2]+1){if(mutant==="gap"){t[2]=rev;t[3][k]=val;return t;}return sync(s);}
   // An event may be historical; the input domain below admits only a valid current revision
   t[2]=rev;t[3][k]=val;t[4]|=1<<k;return t;
 }
 function schedule(s,k){
   const t=copy(s);if(!(s[4]&(1<<k)))return t;
   if(s[5]!==-1){if(mutant==="overflow")t[4]&=~(1<<k);return t;}
   t[5]=k;return t;
 }
 function drain(s){
   const t=copy(s);if(s[5]===-1)return t;
   const k=s[5];t[6][k]=s[3][k];t[4]&=~(1<<k);t[5]=-1;return t;
 }
 const add=t=>{transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t)}};
 for(let i=0;i<q.length;i++){
   const s=q[i];
   assert(s[2]<=s[0],"cursor ahead");
   if(s[2]===s[0])assert(key(s[1])===key(s[3]),"current cursor with stale snapshot");
   for(let k=0;k<2;k++)if(s[3][k]!==s[6][k])assert(s[4]&(1<<k),"lost dirty key");
   assert(s[5]===-1||s[5]===0||s[5]===1,"queue capacity");
   if(s[5]!==-1)assert(s[4]&(1<<s[5]),"queued work must remain dirty");
   if(s[0]<max)for(let k=0;k<2;k++){
     const t=copy(s);t[0]++;t[1][k]^=1;add(t); // lost notification
     const delivered=deliver(t,t[0],k,t[1][k]);
     if(t[0]>s[2]+1){gaps++;assert(key(delivered[3])===key(t[1]),"gap not resynchronized");}
     add(delivered);
   }
   for(let k=0;k<2;k++){
     const t=schedule(s,k);
     if(s[5]!==-1&&(s[4]&(1<<k))){overflows++;assert(t[4]===s[4],"overflow lost dirty key");}
     add(t);
     if(s[2]>0)for(let val=0;val<=1;val++){
       const t=deliver(s,s[2],k,val);duplicates++;assert(key(t)===key(s),"duplicate changed state");add(t);
     }
   }
   add(sync(s));if(s[5]!==-1){drains++;add(drain(s));}
   // Conditional progress after stable store, one atomic snapshot and fair queue service.
   let t=sync(s);
   for(let j=0;j<3;j++){
      if(t[5]!==-1)t=drain(t);
      else if(t[4])t=drain(schedule(t,(t[4]&1)?0:1));
   }
   assert(t[4]===0&&t[5]===-1&&key(t[6])===key(t[1]),"stable store did not converge");
   converged++;
 }
 assert(overflows&&gaps&&duplicates&&drains&&converged,"vacuous");
 return {states:seen.size,transitions,overflows,gaps,duplicates,drains,converged,queueCapacity:cap};
}
const result=verifyWatch();
for(const mutant of ["gap","overflow","duplicate"]){let caught=false;try{verifyWatch(mutant)}catch(e){caught=true;console.log(mutant+": "+e.message)}if(!caught)throw Error("survived "+mutant);}
console.log(JSON.stringify(result));
