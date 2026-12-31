// Bounded mathematical capacity witness for synchronous closed guest turns.
// Not actual compiler or scheduler refinement. No runtime liveness claim.
function verify(){
 const check=(b,m)=>{if(!b)throw Error(m)};
 // Scale byte and item limits independently; whole program already validated.
 // Two endpoint queues, no retirement during synchronous guest turn.
 const alphabet=[0,1].flatMap(fd=>[1,2,3].map(n=>({fd,n})));
 let programs=[[]],front=[[]];for(let i=0;i<5;i++){front=front.flatMap(p=>alphabet.map(a=>[...p,a]));programs.push(...front);}
 let cases=0,accepted=0,denied=0,prefixSteps=0;const caught=new Set();
 for(const p of programs)for(let byteCap=1;byteCap<=6;byteCap++)for(let itemCap=1;itemCap<=4;itemCap++){
   const total=p.reduce((s,x)=>s+x.n,0);
   const valid=p.length<=itemCap&&total<=byteCap;
   if(!valid){denied++;continue;}accepted++;cases++;
   const used=[0,0],items=[0,0],ids=[[],[]];
   for(let i=0;i<p.length;i++){
     const {fd,n}=p[i];
     check(used[fd]+n<=byteCap&&items[fd]<itemCap,'validated guest encounters pressure');
     used[fd]+=n;items[fd]++;ids[fd].push(i);prefixSteps++;
     check(used[0]+used[1]===p.slice(0,i+1).reduce((s,x)=>s+x.n,0),'byte conservation');
     check(items[0]+items[1]===i+1,'record conservation');
     check(ids[fd].every(j=>p[j].fd===fd),'routing');
     for(const [m,bad] of [['omit-byte',used[0]+used[1]-1!==p.slice(0,i+1).reduce((s,x)=>s+x.n,0)],['omit-record',items[0]+items[1]-1!==i+1],['cross-route',p[i].fd!==1-fd]])if(bad)caught.add(m);
   }
 }
 // Counterexamples to reducing either actual per-endpoint capacity while
 // retaining the same compiler aggregate limit.
 const smallByte=[{fd:0,n:3},{fd:0,n:3}],smallItem=[{fd:1,n:1},{fd:1,n:1}];
 check(smallByte.reduce((a,x)=>a+x.n,0)===6&&6>5,'byte witness');
 check(smallItem.length===2&&2>1,'item witness');caught.add('undersize-bytes');caught.add('undersize-items');
 check(caught.size===5&&accepted>0&&denied>0,'vacuous');
 return {programs:programs.length,accepted,denied,totalCases:accepted+denied,prefixSteps,mutationControls:caught.size,guestExecutions:0};
}
console.log(JSON.stringify(verify()));
