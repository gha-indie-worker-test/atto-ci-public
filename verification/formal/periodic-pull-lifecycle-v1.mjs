// Finite single-interval model (period 2, time 0..8, up to 3 pulls).
function explore(mutant="none"){
 const initial={time:0,last:0,busy:0,issued:0,deadline:0,closed:false,emitted:[],skipped:0};
 const queue=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
 let edges=0,denied=0,publications=0;
 const key=s=>JSON.stringify(s);
 for(let i=0;i<queue.length;i++){
  const {s,trace}=queue[i],moves=[];
  if(s.time<8)moves.push(["tick",{...s,time:s.time+1}]);
  if(!s.closed && s.issued<3){
   if(!s.busy||mutant==="double-pull")moves.push(["pull",{...s,busy:s.issued+1,issued:s.issued+1,deadline:2*Math.max(s.last+1,Math.floor(s.time/2))}]);
   else denied++;
  }
  if(!s.closed)moves.push(["close",{...s,closed:true,busy:mutant==="retain-on-close"?s.busy:0,deadline:mutant==="retain-on-close"?s.deadline:0}]);
  for(let ticket=1;ticket<=s.issued;ticket++){
   if(!s.busy||ticket!==s.busy||s.closed){denied++;continue}
   if(s.time<s.deadline&&mutant!=="early-publication"){denied++;continue}
   const index=mutant==="reuse-index"?s.last:Math.max(s.last+1,Math.floor(s.time/2));
   moves.push(["publish:"+ticket,{...s,busy:0,deadline:0,last:index,emitted:[...s.emitted,index],skipped:s.skipped+index-s.last-1}]);
  }
  for(const [a,n] of moves){
   edges++;
   let failure=null;
   if(a==="pull"&&s.busy)failure="overlapping logical pulls";
   else if(n.closed&&n.busy)failure="closed interval retains publication authority";
   else if(a.startsWith("publish")){
    publications++;
    if(n.last<=s.last)failure="nonincreasing release index";
    else if(2*n.last>n.time)failure="publication before due time";
    else if(n.last!==Math.floor(n.time/2))failure="not latest due";
    else if(n.skipped+n.emitted.length!==n.last)failure="skip accounting";
   }
   if(failure)return {failure,trace:[...trace,a]};
   const k=key(n);if(!seen.has(k)){seen.add(k);queue.push({s:n,trace:[...trace,a]})}
  }
 }
 return {states:queue.length,edges,denied,publications};
}
const baseline=explore(),mutants=Object.fromEntries(["double-pull","retain-on-close","early-publication","reuse-index"].map(x=>[x,explore(x)]));
if(baseline.failure||Object.values(mutants).some(x=>!x.failure)||baseline.states!==183||baseline.edges!==298)throw Error("model failure");
console.log(JSON.stringify({baseline,mutants},null,2));
