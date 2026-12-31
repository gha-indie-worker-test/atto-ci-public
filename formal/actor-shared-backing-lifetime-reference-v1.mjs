// One-slot bounded abstract ownership/backing model; no native allocator proof.
function run(){
 const bits=[1,2], modes=["shared-backing","private-arena"], sizes=[1,2], budgets=[1,2,3], caps=[0,1,2]; // cap=0 means no actor-specific ceiling
 const key=s=>JSON.stringify(s), check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const actions=["allocateA","allocateB","prepareA","prepareB","commit","recover","disposeEscrow","freeze","retainA","retainB","dropA","dropB","pin","unpin","stopA","stopB","retire","staleRetire"];
 const mutations=["private-transfer","early-retire","double-physical-charge","no-destination-quota","drop-last-while-pinned","revoke-on-origin-stop"];
 const killed=Object.fromEntries(mutations.map(m=>[m,0]));
 let states=0,edges=0,rejected=0,transfer=0,retainedAfterStop=0,configurations=0;
 for(const mode of modes)for(const size of sizes)for(const budget of budgets)for(const capA of caps)for(const capB of caps){
  configurations++;
  const cap=a=>a===1?capA:capB;
  const fits=a=>cap(a)===0||size<=cap(a);
  // One abstract payload slot, no concurrent transitions; generation bound is deliberate.
  const init={phase:"free",owner:0,origin:0,retains:0,pin:0,alive:3,g:0,physical:0};
  function step(s,a,mut=""){
   const n={...s}; const live=x=>(s.alive&x)!==0;
   const actor=a.endsWith("A")?1:2;
   if(a.startsWith("allocate")&&s.phase==="free"&&s.g<2&&live(actor)&&size<=budget&&fits(actor)){
    Object.assign(n,{phase:"owned",owner:actor,origin:actor,g:s.g+1,physical:size});return n;
   }
   if(a.startsWith("prepare")&&s.phase==="owned"&&s.owner===actor&&live(actor)&&!s.pin){n.phase="escrow";return n;}
   if(a==="commit"&&s.phase==="escrow"&&live(3^s.owner)&&
     (mode==="shared-backing"||mut==="private-transfer")&&(fits(3^s.owner)||mut==="no-destination-quota")){
    n.owner=3^s.owner;n.phase="owned";if(mut==="double-physical-charge")n.physical+=size;return n;
   }
   if(a==="recover"&&s.phase==="escrow"&&live(s.owner)){n.phase="owned";return n;}
   if(a==="disposeEscrow"&&s.phase==="escrow"&&!live(s.owner)){n.phase="retiring";n.owner=0;return n;}
   if(a==="freeze"&&s.phase==="owned"&&live(s.owner)&&!s.pin&&mode==="shared-backing"){
    n.phase="frozen";n.retains=s.owner;n.owner=0;return n;
   }
   if(a.startsWith("retain")&&s.phase==="frozen"&&live(actor)&&!(s.retains&actor)){n.retains|=actor;return n;}
   if(a.startsWith("drop")&&s.phase==="frozen"&&(s.retains&actor)){n.retains&=~actor;if(!n.retains)n.phase="retiring";
    if(mut==="drop-last-while-pinned"&&!n.retains&&s.pin){n.physical=0;}return n;}
   if(a.startsWith("drop")&&s.phase==="owned"&&s.owner===actor){n.phase="retiring";n.owner=0;return n;}
   if(a==="pin"&&((s.phase==="owned"&&live(s.owner))||(s.phase==="frozen"&&(s.retains&s.alive)))&&!s.pin){n.pin=1;return n;}
   if(a==="unpin"&&s.pin){n.pin=0;return n;}
   if(a.startsWith("stop")&&live(actor)){
    n.alive&=~actor;
    if(s.phase==="owned"&&s.owner===actor){n.phase="retiring";n.owner=0;}
    if(s.phase==="frozen"&&(s.retains&actor)){n.retains&=~actor;if(!n.retains)n.phase="retiring";}
    if(mut==="revoke-on-origin-stop"&&s.phase==="frozen"&&s.origin===actor){n.retains=0;n.phase="retiring";}
    return n;
   }
   if(a==="retire"&&s.phase==="retiring"&&(!s.pin||mut==="early-retire")){
    Object.assign(n,{phase:"free",origin:0,owner:0,retains:0,pin:0,physical:0});return n;
   }
   return null;
  }
  function invariant(s){
   if(s.physical!==(s.phase==="free"?0:size)||s.physical>budget)return false;
   if(s.phase==="free"&&(s.pin||s.retains||s.owner||s.origin))return false;
   if(s.phase==="owned"&&(!bits.includes(s.owner)||!(s.alive&s.owner)||!fits(s.owner)))return false;
   if(s.phase==="escrow"&&(!bits.includes(s.owner)||s.pin||!fits(s.owner)))return false;
   if((s.phase==="owned"||s.phase==="escrow")&&mode==="private-arena"&&s.owner!==s.origin)return false;
   if(s.phase==="frozen"&&(!s.retains||s.owner||mode!=="shared-backing"||(s.retains&~s.alive)))return false;
   if(s.phase==="retiring"&&(s.owner||s.retains))return false;
   return true;
  }
  function transitionValid(s,a,n){
   if(!invariant(n))return false;
   if(n.g!==s.g+(a.startsWith("allocate")?1:0))return false;
   if(s.pin&&a!=="unpin"&&(!n.pin||n.physical!==s.physical))return false;
   if(a==="commit"&&(s.physical!==n.physical||n.owner!==(3^s.owner)))return false;
   if(a.startsWith("stop")&&s.phase==="frozen"){
    const actor=a.endsWith("A")?1:2;
    if(n.retains!==(s.retains&~actor))return false;
   }
   return true;
  }
  const todo=[init],seen=new Set([key(init)]);
  for(let i=0;i<todo.length;i++){
   const s=todo[i];states++;check(invariant(s),"state invariant");
   for(const a of actions){
    const n=step(s,a);edges++;
    if(!n){rejected++;}else{
     check(transitionValid(s,a,n),"transition invariant "+a);
     if(a==="commit")transfer++;
     if(a.startsWith("stop")&&s.phase==="frozen"&&n.phase==="frozen")retainedAfterStop++;
     if(!seen.has(key(n))){seen.add(key(n));todo.push(n);}
    }
    for(const m of mutations){
     const bad=step(s,a,m);if(bad&&!transitionValid(s,a,bad))killed[m]++;
    }
   }
  }
 }
 for(const m of mutations)check(killed[m]>0,"surviving mutation "+m);
 return {configurations,states,edges,rejected,transfer,retainedAfterStop,mutationWitnesses:killed};
}
console.log(JSON.stringify(run()));
