// Bounded retry policy reference: definitively settled attempts only; no unknown outcome retry or physical effects.
// Three generations, two attempts per generation, six nonreused operation tickets; countdown abstraction.
function verifyRetry(mutant="none"){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 // generation, phase, current-generation attempts, last ticket, pending [ticket,generation], cooldown [ticket,generation,remaining]
 const start=[0,"ready",0,0,null,null], key=JSON.stringify, q=[start], seen=new Set([key(start)]);
 let edges=0,admit=0,failed=0,late=0,stale=0,wakes=0,exhausted=0,changes=0,progress=0;
 function step(s,op,id=0){
   const [g,phase,a,n,p,timer]=s,t=s.slice();
   if(op==="change"&&g<2){
     t[0]++;t[2]=0;t[5]=null;
     if(p&&mutant!=="forget_pending"){t[1]="running";}else{t[1]="ready";t[4]=null;}
   }else if(op==="admit"&&(phase==="ready"||mutant==="retry_exhausted"&&phase==="exhausted")&&n<6){
     t[1]="running";t[2]++;t[3]++;t[4]=[t[3],g];
   }else if((op==="success"||op==="failure")&&p&&(id===p[0]||mutant==="wrong_ticket")){
     t[4]=null;
     if(p[1]!==g){t[1]=mutant==="clear_newer"&&op==="success"?"clean":"ready";}
     else if(op==="success")t[1]="clean";
     else if(a===2)t[1]="exhausted";
     else{t[1]="cooldown";t[5]=[id,g,a];if(mutant==="reset_attempts")t[2]=0;}
   }else if(op==="tick"&&timer&&timer[2]>0){t[5]=[timer[0],timer[1],timer[2]-1];}
   else if(op==="wake"&&timer&&(id===timer[0]||mutant==="stale_wake")&&(timer[2]===0||mutant==="early_wake")){
     t[1]="ready";t[5]=null;
   }
   return t;
 }
 const add=t=>{edges++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t)}};
 for(let i=0;i<q.length;i++){
   const s=q[i],[g,phase,a,n,p,timer]=s;
   assert(a>=0&&a<=2&&n<=6,"attempt budget exceeded");
   assert((phase==="running")===!!p&&(phase==="cooldown")===!!timer,"phase reservation mismatch");
   if(p)assert(p[0]===n&&p[1]<=g,"invalid operation reservation");
   if(timer)assert(timer[1]===g&&timer[0]===n&&timer[2]>=0,"invalid cooldown");
   if(phase==="exhausted")assert(a===2,"premature exhaustion");
   for(const op of ["change","admit","success","failure","tick","wake"])for(const id of ["success","failure","wake"].includes(op)?[0,1,2,3,4,5,6,7]:[0]){
     const t=step(s,op,id);
     if(op==="change"&&g<2){
       changes++;assert(key(t[4])===key(p),"new generation discarded accepted work");
       assert(t[2]===0&&!t[5],"new generation retained obsolete retry timer");
     }
     if(op==="admit"){
       if(phase!=="ready"||n===6)assert(key(t)===key(s),"admission outside ready phase");
       else{admit++;assert(t[2]===a+1&&t[3]===n+1&&t[4][1]===g,"retry accounting");}
     }
     if(op==="success"||op==="failure"){
       if(!p||id!==p[0]){stale++;assert(key(t)===key(s),"stale completion mutated current work");}
       else if(p[1]!==g){late++;assert(t[1]==="ready"&&t[2]===a&&!t[4]&&!t[5],"old completion cleared or delayed new generation");}
       else if(op==="failure"){
         failed++;assert(t[2]===a,"failed attempt refunded retry budget");
         if(a===2){exhausted++;assert(t[1]==="exhausted"&&!t[5],"retry exhaustion not terminal");}
         else assert(t[1]==="cooldown"&&t[5][2]>0,"missing positive retry delay");
       }else assert(t[1]==="clean"&&!t[4],"current success did not settle");
     }
     if(op==="wake"){
       if(timer&&id===timer[0]&&timer[2]===0){wakes++;assert(t[1]==="ready"&&!t[5],"valid wake did not enable retry");}
       else assert(key(t)===key(s),"stale or early wake enabled retry");
     }
     add(t);
   }
   // Constructive success if a stable generation is not terminal and operations succeed.
   let t=s;
   if(t[4])t=step(t,"success",t[4][0]);
   if(t[5]){while(t[5][2]>0)t=step(t,"tick");t=step(t,"wake",t[5][0]);}
   if(t[1]==="ready"&&t[3]<6){t=step(t,"admit");t=step(t,"success",t[4][0]);}
   if(t[1]!=="exhausted"&&t[3]<6){assert(t[1]==="clean","available stable success path did not settle");progress++;}
 }
 assert(admit&&failed&&late&&stale&&wakes&&exhausted&&changes&&progress,"vacuous");
 return {states:seen.size,edges,admit,failed,late,stale,wakes,exhausted,changes,progress};
}
const result=verifyRetry();
for(const [m,w] of Object.entries({"forget_pending":"new generation discarded accepted work","wrong_ticket":"stale completion mutated current work","clear_newer":"old completion cleared or delayed new generation","reset_attempts":"failed attempt refunded retry budget","stale_wake":"stale or early wake enabled retry","early_wake":"stale or early wake enabled retry","retry_exhausted":"admission outside ready phase"})){let caught=false;try{verifyRetry(m)}catch(e){if(e.message!==w)throw e;caught=true;console.log(m+": "+e.message)}if(!caught)throw Error("surviving mutant "+m);}
console.log(JSON.stringify(result));
