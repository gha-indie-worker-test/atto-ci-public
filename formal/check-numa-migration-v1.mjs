// Bounded candidate protocol only: no physical heap migration or guest evidence.
function verifyMigration(){
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 // State: one actor, two physical nodes, one unit source allocation,
 // optional destination reservation, 3 bounded migration attempts.
 // This models quiescent remapping, not copying a physical live heap.
 function explore(mutant){
  const init={phase:"active",home:0,epoch:0,attempt:0,lease:0,pins:0,charges:1,copy:false,allowed:3};
  const seen=new Set([JSON.stringify(init)]),queue=[init];let edges=0;
  const valid=s=>{
   check(s.charges===(s.phase==="dead"?0:s.phase==="staged"?2:1),"charge conservation");
   check(s.phase!=="dead"||(!s.lease&&!s.pins),"retired with outstanding work");
   check(s.phase!=="staged"||(!s.lease&&!s.pins),"staged while pinned");
   check(s.phase==="staged"||!s.copy,"unpublished copy leaked");
   check(s.lease===0||s.lease===s.epoch+1,"stale execution lease");
  };
  for(let i=0;i<queue.length;i++){
   const s=queue[i];valid(s);const next=[];
   const add=(p)=>next.push({...s,...p});
   const target=1-s.home;
   if(s.phase==="active"){
    if(!s.lease&&(s.allowed&(1<<s.home)))add({lease:s.epoch+1});
    if(s.lease&&!s.pins)add({pins:1});
    if(s.attempt<3)add({phase:"draining",attempt:s.attempt+1});
   }
   if(s.lease&&!s.pins)add({lease:0});
   if(s.pins)add({pins:0});
   if(s.phase==="draining"){
    if((!s.lease&&!s.pins||mutant==="pin")&&(s.allowed&(1<<target)))add({phase:"staged",charges:2});
    add({phase:"active"});
   }
   if(s.phase==="staged"){
    if(!s.copy)add({copy:true});
    for(let receipt=1;receipt<=s.attempt;receipt++){
     if((receipt===s.attempt||mutant==="stale")&&s.copy&&(s.allowed&(1<<target)||mutant==="authority")){
      check(receipt===s.attempt,"stale migration completion");
      check(s.allowed&(1<<target),"unauthorized destination commit");
      add({phase:"active",home:target,epoch:s.epoch+1,copy:false,charges:1});
     }
    }
    add({phase:"active",copy:false,charges:mutant==="refund"?2:1});
   }
   if(["active","draining","staged"].includes(s.phase)){
    add({phase:"retiring",copy:false,charges:1});
    // Revocation is monotone in this bounded model.
    for(let allowed=0;allowed<4;allowed++)if(allowed!==s.allowed&&(allowed&s.allowed)===allowed){
     add({allowed});
    }
   }
   if(s.phase==="retiring"&&(!s.lease&&!s.pins||mutant==="retire"))add({phase:"dead",charges:0});
   for(const n of next){edges++;valid(n);const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n)}}
  }
  return {states:seen.size,edges};
 }
 const good=explore("none"),mutations=[];
 for(const [m,want] of [["pin","staged while pinned"],["stale","stale migration completion"],["authority","unauthorized destination commit"],["refund","charge conservation"],["retire","retired with outstanding work"]]){
  let got="";try{explore(m)}catch(e){got=e.message}check(got===want,m+": "+got);mutations.push(m);
 }
 return {...good,mutations};
}
console.log(JSON.stringify(verifyMigration()));
