// Bounded concrete-ring versus abstract-free-FIFO differential model.
// Not a C++/JVM memory-model or actual implementation refinement theorem.
function verifyFreeFifo(){
 const assert=(ok,m)=>{if(!ok)throw Error(m)};
 function explore(N,G,mutant=""){
  // Reference free FIFO and concrete circular array are advanced independently.
  // p: 0 free/exhausted, 1 reserved, 2 ready, 3 running.
  const initial={p:Array(N).fill(0),g:Array(N).fill(0),ring:Array.from({length:N},(_,i)=>i),head:0,tail:0,count:N,ref:Array.from({length:N},(_,i)=>i),ready:[],active:-1,sealed:false};
  const key=s=>JSON.stringify(s),seen=new Set([key(initial)]),states=[initial];let edges=0,accepted=0,denied=0;
  const inv=s=>{
   assert(s.head>=0&&s.head<N&&s.tail>=0&&s.tail<N&&s.count>=0&&s.count<=N,"ring bounds");
   assert(s.tail===(s.head+s.count)%N,"cursor conservation");
   const logical=Array.from({length:s.count},(_,i)=>s.ring[(s.head+i)%N]);
   assert(JSON.stringify(logical)===JSON.stringify(s.ref),"ring/reference order mismatch");
   assert(new Set(logical).size===logical.length,"duplicate free index");
   for(let i=0;i<N;i++){
    assert(logical.includes(i)===(s.p[i]===0&&s.g[i]<G),"free membership mismatch");
    assert(s.ready.includes(i)===(s.p[i]===2),"ready membership mismatch");
    assert((s.active===i)===(s.p[i]===3),"active membership mismatch");
   }
   assert(new Set(s.ready).size===s.ready.length,"duplicate ready");
  };
  const ops=[["reserve",0,0],["dispatch",0,0],["finish",0,0],["seal",0,0]];
  for(let i=0;i<N;i++)for(let g=1;g<=G;g++)for(const op of ["complete","cancel"])ops.push([op,i,g]);
  for(let k=0;k<states.length;k++)for(const [op,i,g] of ops){
   const s=states[k],n=JSON.parse(key(s));let ok=false;
   const release=j=>{
    n.p[j]=0;
    if(n.g[j]<G)n.ref.push(j);
    if(n.g[j]<G||mutant==="exhausted"){
     n.ring[mutant==="wrong-tail"?n.head:n.tail]=j;
     n.tail=(n.tail+1)%N;++n.count;
    }
   };
   if(op==="reserve"&&!s.sealed&&n.ref.length){
    const expected=n.ref.shift(),actual=n.ring[n.head];assert(actual===expected,"wrong reservation order");
    if(mutant!=="no-head")n.head=(n.head+1)%N;
    if(mutant!=="no-count")--n.count;
    n.g[actual]++;n.p[actual]=1;ok=true;
   }
   if(op==="complete"&&s.p[i]===1&&s.g[i]===g){n.p[i]=2;n.ready.push(i);ok=true;}
   if(op==="cancel"&&s.p[i]===1&&s.g[i]===g){release(i);ok=true;}
   if(op==="dispatch"&&s.active===-1&&s.ready.length){const j=n.ready.shift();n.active=j;n.p[j]=3;ok=true;}
   if(op==="finish"&&s.active!==-1){release(s.active);n.active=-1;ok=true;}
   if(op==="seal"&&!s.sealed){n.sealed=true;ok=true;}
   inv(n);edges++;
   if(ok)accepted++;else{denied++;assert(key(n)===key(s),"denial mutated state");}
   const id=key(n);if(!seen.has(id)){seen.add(id);states.push(n);}
  }
  return {N,G,states:seen.size,edges,accepted,denied};
 }
 const profiles=[[1,3],[2,2],[3,2],[4,1]].map(([n,g])=>explore(n,g));
 const controls={};
 for(const m of ["wrong-tail","no-head","no-count","exhausted"]){try{explore(2,2,m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}assert(controls[m]!=="ESCAPED","undetected "+m);}
 // Closed-form serial prediction before the final cycle: all reusable slots
 // retain a generation count floor(k/N) or ceil(k/N), and remain available.
 let serial=0;
 for(let N=1;N<=128;N++){
  const queue=Array.from({length:N},(_,i)=>i),g=Array(N).fill(0);
  for(let k=0;k<3*N;k++){
   assert(queue.length===(k<2*N?N:3*N-k),"serial available capacity");
   const slot=queue.shift();assert(slot===k%N,"serial rotation");
   assert(++g[slot]===Math.floor(k/N)+1,"serial generation distribution");
   if(g[slot]<3)queue.push(slot);serial++;
  }
  assert(queue.length===0,"serial exhaustion");
 }
 return {profiles,controls,serial};
}
console.log(JSON.stringify(verifyFreeFifo()));
