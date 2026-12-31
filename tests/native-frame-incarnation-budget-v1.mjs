// Bounded native frame incarnation and exact slot accounting model.
function verify(){
 const S=2,A=2,G=2,T=4,L=3,R=4;
 const init={gen:[1,1],closed:[false,false],slots:[null,null],used:[0,0],total:0,next:1};
 const key=JSON.stringify, check=(b,m)=>{if(!b)throw Error(m)};
 const ops=[];
 for(let a=0;a<A;a++)for(let g=1;g<=G;g++){
  for(const op of ["retire","restart"])ops.push({op,a,g});
  for(let size=1;size<=2;size++)ops.push({op:"push",a,g,size});
  for(let i=0;i<S;i++)for(let t=1;t<=T;t++)ops.push({op:"pop",a,g,i,t});
 }
 function step(s,o,mut=""){
  const n=JSON.parse(key(s)),{op,a,g,i,t,size}=o;
  if(s.gen[a]!==g&&mut!=="stale-generation")return null;
  if(op==="push"){
   if(s.closed[a]||s.next===T+1||s.used[a]+size>L||s.total+size>R)return null;
   const j=s.slots.findIndex(f=>f===null);if(j<0)return null;
   n.slots[j]={a,g:s.gen[a],t:s.next,size};n.next++;n.used[a]+=size;n.total+=size;return n;
  }
  if(op==="pop"){
   const f=s.slots[i];if(s.closed[a]||!f||f.a!==a||f.g!==g||(f.t!==t&&mut!=="stale-serial"))return null;
   n.slots[i]=null;n.used[a]-=f.size;n.total-=f.size;return n;
  }
  if(op==="retire"){
   if(s.closed[a])return null;
   for(let j=0;j<S;j++){const f=s.slots[j];if(f&&f.a===a){n.slots[j]=null;n.used[a]-=f.size;if(mut!=="lost-refund")n.total-=f.size;}}
   n.closed[a]=true;return n;
  }
  if(op==="restart"){
   if(!s.closed[a]||(g===G&&mut!=="wrap"))return null;
   n.gen[a]=g===G?1:g+1;n.closed[a]=false;return n;
  }
  return null;
 }
 function valid(n){
  const sums=[0,0];for(const f of n.slots)if(f){if(n.closed[f.a]||f.g!==n.gen[f.a]||f.t>=n.next)return false;sums[f.a]+=f.size;}
  return sums.every((v,a)=>v===n.used[a]&&v<=L)&&n.total===sums[0]+sums[1]&&n.total<=R;
 }
 const q=[init],seen=new Set([key(init)]),mutants=Object.fromEntries(["stale-generation","stale-serial","lost-refund","wrap"].map(m=>[m,0]));let checks=0,accepted=0,retired=0,restarts=0,stale=0;
 for(let k=0;k<q.length;k++)for(const o of ops){const s=q[k],n=step(s,o);checks++;
  if(s.gen[o.a]!==o.g){stale++;check(!n,"stale generation accepted");}
  if(n){accepted++;check(valid(n),"slot accounting");check(n.gen.every((g,a)=>g>=s.gen[a]&&g<=G),"generation monotonicity");if(o.op==="retire"){retired++;check(n.used[1-o.a]===s.used[1-o.a],"sibling charge");}if(o.op==="restart")restarts++;const z=key(n);if(!seen.has(z)){seen.add(z);q.push(n);}}
  for(const m of Object.keys(mutants)){const x=step(s,o,m);if(x&&key(x)!==key(n)&&(!valid(x)||s.gen[o.a]!==o.g||x.gen.some((g,a)=>g<s.gen[a])||(o.op==="pop"&&s.slots[o.i]?.t!==o.t)))mutants[m]++;}
 }
 check(Object.values(mutants).every(x=>x>0),"undetected mutant");
 return {states:seen.size,checks,accepted,retired,restarts,stale,mutants,scope:"two actors/two slots, generation 1..2, four serials, payloads 1..2, serialized operations; no production scheduler or weak-memory proof"};
}
console.log(JSON.stringify(verify()));
