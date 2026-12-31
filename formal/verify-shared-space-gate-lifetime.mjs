// Bounded abstract shared-root model. Trusted alias assignment is a premise.
// Not a C++ memory-model or production scheduler refinement proof.
function verifySharedGate(){
 const check=(v,m)=>{if(!v)throw Error(m)};
 function explore(mutant=""){
  // Two roots, fixed distinct owning threads, four immutable view slots.
  // Running callback pins root independently of the initiating view lifetime.
  const start={views:[0,0,1,-1],active:[0,0],sealed:[false,false],alive:[true,true]};
  const key=s=>JSON.stringify(s),seen=new Set([key(start)]),states=[start];
  let edges=0,accept=0,deny=0,overlap=0;
  const actions=[];
  for(let v=0;v<4;v++){
   for(const op of ["drop","seal"])actions.push([op,v,0]);
   for(let t=0;t<3;t++)actions.push(["enter",v,t]);
   for(let w=0;w<4;w++)actions.push(["clone",v,w]);
  }
  for(let r=0;r<2;r++)actions.push(["finish",r,0]);
  const inv=s=>{
   for(let r=0;r<2;r++){
    check(s.active[r]>=0&&s.active[r]<=1,"multiple active callbacks on shared root");
    const expected=s.views.includes(r)||s.active[r]>0;
    check(s.alive[r]===expected,"physical gate lifetime not pinned");
    const retired=s.sealed[r]&&(mutant==="early-retire"||s.active[r]===0);
    check(!retired||s.active[r]===0,"retired before physical release");
   }
  };
  for(let i=0;i<states.length;i++)for(const [op,v,t] of actions){
   const s=states[i],n=JSON.parse(key(s));const r=s.views[v];let ok=false;
   if(op==="enter"&&r>=0&&(t===r||mutant==="foreign")&&!s.sealed[r]&&(s.active[r]===0||mutant==="split-gates")){
    check(t===r,"foreign entry");++n.active[r];ok=true;
   }
   if(op==="finish"&&s.active[v]>0){--n.active[v];ok=true;}
   if(op==="drop"&&r>=0){n.views[v]=-1;ok=true;}
   if(op==="seal"&&r>=0&&!s.sealed[r]){n.sealed[r]=true;ok=true;}
   if(op==="clone"&&r>=0&&s.views[t]===-1){n.views[t]=r;ok=true;}
   for(let j=0;j<2;j++)n.alive[j]=n.views.includes(j)||(mutant!=="no-pin"&&n.active[j]>0);
   inv(n);
   if(n.active[0]&&n.active[1])overlap++;
   if(ok)accept++;else{deny++;check(key(n)===key(s),"denial changed state");}
   edges++;const k=key(n);if(!seen.has(k)){seen.add(k);states.push(n);}
  }
  return {states:states.length,edges,accept,deny,overlap};
 }
 const result=explore(),controls={};
 for(const m of ["foreign","split-gates","early-retire","no-pin"]){try{explore(m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}check(controls[m]!=="ESCAPED","negative control failed");}
 return {result,controls};
}
console.log(JSON.stringify(verifySharedGate()));
