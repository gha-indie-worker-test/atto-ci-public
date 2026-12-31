// Bounded reference model. Receiver acceptance is abstract, not network execution.
function verifyOutbox(){
 const initial={generation:1,active:true,committed:false,version:0,outbox:[],delivered:0};
 const modes=["splitCommit","duplicateAppend","staleCommit","staleAck","ackBeforeDelivery","dropOnCrash","ackWithoutReceipt"];
 const clone=x=>JSON.parse(JSON.stringify(x));
 function edges(s,mode="none"){
   const out=[];
   const add=(op,t,valid=true)=>out.push({op,t,valid});
   if(s.active)add("retire",{...s,active:false});
   if(!s.active&&s.generation<2)add("replace",{...s,active:true,generation:s.generation+1});
   for(let g=1;g<=2;g++){
     const authorized=s.active&&g===s.generation;
     if(authorized||mode==="staleCommit"){
       const t=clone(s);
       if(!s.committed){t.committed=true;t.version=1;t.outbox=mode==="splitCommit"?[]:[0,0];}
       else if(mode==="duplicateAppend")t.outbox.push(0,0);
       add("commit",t,authorized);
     }
     for(let i=0;i<s.outbox.length;i++){
       const delivered=(s.delivered&(1<<i))!==0;
       if((authorized||mode==="staleAck")&&(delivered||mode==="ackBeforeDelivery")){
         for(const receipt of [true,false]){
           if(!receipt&&mode!=="ackWithoutReceipt")continue;
           const t=clone(s);t.outbox[i]=1;
           add("ack",t,authorized&&delivered&&receipt);
         }
       }
     }
   }
   for(let i=0;i<s.outbox.length;i++)if(!s.outbox[i]){
     const t=clone(s);t.delivered|=1<<i;add("receiver accepts stable id",t);
   }
   add("crash",{...s,active:false,outbox:mode==="dropOnCrash"?[]:s.outbox.slice()});
   return out;
 }
 function valid(s,e){
   const t=e.t;
   if(!e.valid||t.version!==(t.committed?1:0)||t.outbox.length!==(t.committed?2:0))return false;
   if(t.generation<s.generation||s.committed&&!t.committed)return false;
   if(t.outbox.some((a,i)=>a===1&&(t.delivered&(1<<i))===0))return false;
   if(s.outbox.some((a,i)=>a===1&&t.outbox[i]!==1))return false;
   return true;
 }
 const states=[initial],seen=new Set([JSON.stringify(initial)]),witnesses=Object.fromEntries(modes.map(x=>[x,0]));let transitions=0;
 for(let i=0;i<states.length;i++){
   const s=states[i];
   for(const e of edges(s)){
     if(!valid(s,e))throw Error(e.op);
     transitions++;const key=JSON.stringify(e.t);if(!seen.has(key)){seen.add(key);states.push(e.t);}
   }
   for(const m of modes)for(const e of edges(s,m))if(!valid(s,e))witnesses[m]++;
 }
 for(const m of modes)if(!witnesses[m])throw Error(m);
 return {states:states.length,transitions,witnesses};
}
console.log(JSON.stringify(verifyOutbox(),null,2));
