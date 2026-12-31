// Abstract bounded registry root and lifecycle check; all historical tickets retained.
// Not a garbage collector or actual JS object-graph refinement proof.
function verifyTicketRegistry(){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 function explore(cap,limit,mutant=""){
  // All issued ticket objects are retained by the abstract caller.
  // Phase 0 = waiting, 1 = queued. A running callback is a separate physical root.
  const initial={next:1,epoch:1,owner:true,closed:false,registry:[],live:[],ready:[],running:null};
  const key=s=>JSON.stringify(s),states=[initial],seen=new Set([key(initial)]);
  let edges=0,accepted=0,denied=0,staleChecks=0;
  const inv=s=>{
   assert(s.registry.every(id=>Number.isInteger(id)&&id>0),"registry retains nonprimitive record");
   assert(new Set(s.registry).size===s.registry.length,"reissued identity");
   assert(s.registry.every(id=>id<s.next),"nonmonotonic issuer");
   assert(s.live.length<=cap,"waiting capacity");
   assert(new Set(s.live.map(x=>x.id)).size===s.live.length,"duplicate live record");
   assert(s.live.every(x=>s.registry[x.ticket]===x.id&&x.epoch===s.epoch),"live record identity");
   assert(s.ready.every(id=>s.live.some(x=>x.id===id&&x.phase===1))&&s.live.filter(x=>x.phase===1).length===s.ready.length,"ready membership");
   assert(new Set(s.ready).size===s.ready.length,"duplicate ready");
   assert(!s.running||!s.live.some(x=>x.id===s.running.id),"physical entry still cancellable");
   assert(!s.closed||s.live.length===0&&s.ready.length===0&&!s.owner,"closed logical roots");
  };
  const actions=[["reserve",0],["enter",0],["finish",0],["retire",0],["attach",0],["close",0]];
  for(let i=0;i<limit;i++)for(const op of ["complete","cancel"])actions.push([op,i]);
  for(let k=0;k<states.length;k++){
   const s=states[k];inv(s);
   for(const [op,ticket] of actions){
    const n=JSON.parse(key(s));let ok=false;
    const id=n.registry[ticket];
    const valid=s.live.some(x=>x.id===id&&x.ticket===ticket);
    if(op==="reserve"&&!s.closed&&s.owner&&s.live.length<cap&&s.registry.length<limit){
     const id=n.next++,r={id,ticket:n.registry.length,epoch:n.epoch,phase:0};
     n.registry.push(mutant==="retain-record"?r:id);n.live.push(r);ok=true;
    }
    if(op==="complete"||op==="cancel"){
     let r=n.live.find(x=>x.id===id);
     if(!r&&mutant==="stale-alias"&&id!==undefined)r=n.live[0];
     if(!valid&&id!==undefined)staleChecks++;
     if(op==="complete"&&r&&r.phase===0){r.phase=1;n.ready.push(r.id);ok=true;}
     if(op==="cancel"&&r){n.live=n.live.filter(x=>x.id!==r.id);n.ready=n.ready.filter(x=>x!==r.id);ok=true;}
     assert(!ok||valid,"stale ticket admitted");
    }
    if(op==="enter"&&!s.running&&s.ready.length){
     const id=n.ready.shift(),r=n.live.find(x=>x.id===id);
     n.running=r;n.live=n.live.filter(x=>x.id!==id);ok=true;
    }
    if(op==="finish"&&s.running){n.running=null;ok=true;}
    if(op==="retire"&&s.owner&&!s.running&&!s.closed){
     n.owner=false;n.live=[];n.ready=[];
     if(mutant==="reset-id")n.next=1;
     ok=true;
    }
    if(op==="attach"&&!s.owner&&!s.closed&&s.epoch<2){n.owner=true;n.epoch++;ok=true;}
    if(op==="close"&&!s.closed&&!s.running){n.closed=true;n.owner=false;n.live=[];n.ready=[];ok=true;}
    inv(n);edges++;if(ok)accepted++;else{denied++;assert(key(n)===key(s),"denial mutated state");}
    const next=key(n);if(!seen.has(next)){seen.add(next);states.push(n);}
   }
  }
  return {cap,limit,states:states.length,edges,accepted,denied,staleChecks};
 }
 const profiles=[[1,3],[2,3],[1,4],[2,4]].map(([cap,limit])=>explore(cap,limit));
 const controls={};for(const m of ["retain-record","reset-id","stale-alias"]){try{explore(2,3,m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}assert(controls[m]!=="ESCAPED","undetected "+m);}
 return {profiles,controls};
}
console.log(JSON.stringify(verifyTicketRegistry()));
