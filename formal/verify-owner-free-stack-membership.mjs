// Bounded serialized reference, not a proof of implementation or weak memory.
function verifyFreeStack(){
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const explore=(N,G,mutant="")=>{
  const initial={sealed:false,g:Array(N).fill(0),p:Array(N).fill(0),free:Array.from({length:N},(_,i)=>N-1-i),ready:[],active:-1};
  const key=s=>JSON.stringify(s),states=[initial],seen=new Set([key(initial)]);
  const actions=[["reserve",0,0],["start",0,0],["finish",0,0],["seal",0,0]];
  for(let i=0;i<N;i++)for(let g=1;g<=G;g++)for(const op of ["complete","cancel"])actions.push([op,i,g]);
  let edges=0,accepted=0,denied=0;
  const inv=s=>{
   check(s.free.length<=N&&s.ready.length<=N,"array bound");
   check(s.free.every(i=>Number.isInteger(i)&&i>=0&&i<N),"free index bound");
   check(s.ready.every(i=>Number.isInteger(i)&&i>=0&&i<N),"ready index bound");
   check(new Set(s.free).size===s.free.length,"duplicate free entry");
   check(new Set(s.ready).size===s.ready.length,"duplicate ready entry");
   for(let i=0;i<N;i++){
    check(s.g[i]>=0&&s.g[i]<=G,"generation bound");
    check(s.free.includes(i)===(s.p[i]===0&&s.g[i]<G),"free membership mismatch");
    check(s.ready.includes(i)===(s.p[i]===2),"ready membership mismatch");
    check((s.active===i)===(s.p[i]===3),"active membership mismatch");
   }
   check(s.active===-1||(s.active>=0&&s.active<N),"active bound");
   const reserved=s.p.filter(x=>x===1).length,exhausted=s.p.filter((p,i)=>p===0&&s.g[i]===G).length;
   check(s.free.length+reserved+s.ready.length+Number(s.active!==-1)+exhausted===N,"partition");
  };
  for(let k=0;k<states.length;k++){
   const s=states[k];inv(s);
   for(const [op,i,g] of actions){
    const n=JSON.parse(key(s));let ok=false;
    const release=j=>{n.p[j]=0;if(n.g[j]<G||mutant==="exhausted-reinsert"){if(mutant!=="omit-return"){n.free.push(mutant==="wrong-index"?(j+1)%N:mutant==="out-of-range"?N:j);if(mutant==="double-return")n.free.push(j);}}};
    if(op==="reserve"&&!s.sealed&&n.free.length){const j=mutant==="peek-not-pop"?n.free[n.free.length-1]:n.free.pop();check(n.p[j]===0&&n.g[j]<G,"bad free pop");n.g[j]++;n.p[j]=1;ok=true;}
    if(op==="complete"&&n.p[i]===1&&n.g[i]===g){n.p[i]=2;n.ready.push(i);ok=true;}
    if(op==="cancel"&&n.p[i]===1&&n.g[i]===g){release(i);ok=true;}
    if(op==="start"&&n.ready.length&&n.active===-1){const j=n.ready.shift();n.active=j;n.p[j]=3;ok=true;}
    if(op==="finish"&&n.active!==-1){release(n.active);n.active=-1;ok=true;}
    if(op==="seal"&&!n.sealed){n.sealed=true;ok=true;}
    inv(n);edges++;
    if(ok)accepted++;else{denied++;check(key(n)===key(s),"denial mutated state");}
    const id=key(n);if(!seen.has(id)){seen.add(id);states.push(n);}
   }
  }
  return {N,G,states:seen.size,edges,accepted,denied};
 };
 const profiles=[[1,3],[2,2],[3,2],[4,1]].map(([n,g])=>explore(n,g));
 const controls={};
 for(const m of ["exhausted-reinsert","omit-return","wrong-index","out-of-range","double-return","peek-not-pop"]){
  try{explore(2,2,m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}check(controls[m]!=="ESCAPED","undetected "+m);
 }
 return {profiles,controls};
}
console.log(JSON.stringify(verifyFreeStack()));
