// Abstract migration-copy protocol only. No DMA, physical page migration or guest claim.
function verifyAsyncCopy() {
 const require=(b,msg)=>{if(!b)throw Error(msg)};
 // One actor, up to three sequential attempts. The copy producer may
 // acknowledge physical retirement independently of logical cancellation.
 function explore(mutant){
  const init={phase:"active",attempt:0,home:0,charge:1,copyLive:false,ready:false,stop:false,allowed:3};
  const queue=[init],seen=new Set([JSON.stringify(init)]);let edges=0,denied=0;
  const invariant=s=>{
   const stage=["staged","cancelling"].includes(s.phase);
   require(s.charge===(s.phase==="dead"?0:stage?2:1),"accounting mismatch");
   require(!s.copyLive||stage,"live copy without reservation");
   require(!s.ready||s.phase==="staged"&&!s.copyLive,"premature publication");
   require(!s.stop||!["active","staged"].includes(s.phase),"stop lost");
  };
  for(let i=0;i<queue.length;i++){
   const s=queue[i];invariant(s);const next=[];const add=p=>next.push({...s,...p});
   const target=1-s.home;
   if(s.phase==="active"&&s.attempt<3&&(s.allowed&(1<<target)))add({phase:"staged",attempt:s.attempt+1,charge:2,copyLive:true});
   if(s.phase==="active")add({phase:"retiring",stop:true});
   if(s.phase==="staged"){
    // Logical cancellation never proves physical copy retirement.
    if(mutant==="earlyRefund")add({phase:"active",charge:1,ready:false});
    else add({phase:"cancelling",ready:false});
    add({phase:"cancelling",stop:true,ready:false});
    if(s.ready&&(s.allowed&(1<<target)))add({phase:"active",home:target,charge:1,ready:false});
    if(mutant==="earlyPublish"&&s.copyLive)add({phase:"active",home:target,charge:1});
   }
   if(s.phase==="cancelling"&&!s.stop)add({stop:true});
   for(let ticket=1;ticket<=3;ticket++){
    if(s.copyLive&&(s.phase==="staged"||s.phase==="cancelling")){
     if(ticket===s.attempt||mutant==="stale"){
      require(ticket===s.attempt,"stale copy retirement");
      if(s.phase==="staged"){
       add({copyLive:false,ready:true}); // successful copy and physical acknowledgement
       add({phase:"cancelling",copyLive:false,ready:false}); // failure
      }else if(mutant==="cancelPublish")add({phase:"active",copyLive:false,ready:false,home:target,charge:1});
      else add({copyLive:false});
     }else denied++;
    }
   }
   if(s.phase==="cancelling"&&!s.copyLive)add({phase:s.stop?"retiring":"active",charge:1,ready:false});
   if(s.phase==="retiring")add({phase:"dead",charge:0});
   if(s.phase!=="dead")for(let mask=0;mask<4;mask++){
    if(mask!==s.allowed&&(mask&s.allowed)===mask){
     if(s.phase==="staged"&&!(mask&(1<<target)))add({allowed:mask,phase:"cancelling",ready:false});
     else add({allowed:mask});
    }
   }
   for(const n of next){
    edges++;
    if(s.phase==="cancelling")require(n.home===s.home,"cancelled copy published");
    invariant(n);const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n)}
   }
  }
  return {states:seen.size,edges,denied};
 }
 const normal=explore("none"),mutations=[];
 for(const [m,want] of [["earlyRefund","live copy without reservation"],["earlyPublish","live copy without reservation"],["stale","stale copy retirement"],["cancelPublish","cancelled copy published"]]){
  let got="";try{explore(m)}catch(e){got=e.message}require(got===want,`${m}: ${got}`);mutations.push(m);
 }
 return {...normal,mutations};
}
console.log(JSON.stringify(verifyAsyncCopy()));
