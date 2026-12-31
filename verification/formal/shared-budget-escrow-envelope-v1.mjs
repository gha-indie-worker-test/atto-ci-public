// Host-only bounded model; two workers, one shared budget, integer trusted tick. Atomic transitions; retirement assumes old owner already unable to spend. No production, liveness, fencing or distributed clock claims.
function model(){
 const B=3,R=1,T=4;
 const initial={t:0,p:B,a:0,b:0,h:[0,0,0,0,0]};
 const total=s=>s.p+s.a+s.b;
 const valid=s=>{
  if(![s.p,s.a,s.b,...s.h].every(x=>Number.isInteger(x)&&x>=0)||total(s)>B)return false;
  for(let i=0;i<=s.t;i++){let n=0;for(let j=i;j<=s.t;j++){n+=s.h[j];if(n>B+R*(j-i))return false;}}
  return true;
 };
 function next(s,mut="none"){
  const o=[];
  if(s.t<T)o.push(["tick",{...s,t:s.t+1,p:Math.min(B-(mut==="refillIgnoresLeases"?0:s.a+s.b),s.p+R)}]);
  for(const w of ["a","b"]){
   for(let c=1;c<=B;c++){
    if(s.p>=c)o.push(["grant",{...s,p:s.p-(mut==="duplicateGrant"?0:c),[w]:s[w]+c}]);
    if(s[w]>=c){
     const h=s.h.slice();h[s.t]+=c;
     o.push(["spend",{...s,[w]:s[w]-c,h}]);
     o.push(["return",{...s,p:s.p+c,[w]:s[w]-c}]);
    }
   }
   if(s[w]>0)o.push(["retire-burn",{...s,[w]:0}]);
  }
  return o;
 }
 const queue=[initial],seen=new Set([JSON.stringify(initial)]);
 const witnesses={refillIgnoresLeases:0,duplicateGrant:0};
 let edges=0,spend=0,grants=0;
 for(let i=0;i<queue.length;i++){
  const s=queue[i];
  if(!valid(s))throw Error("invalid reachable state");
  for(const [op,t] of next(s)){
   edges++;if(op==="spend")spend++;if(op==="grant")grants++;
   if(!valid(t))throw Error("invalid transition "+op);
   const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
  }
  for(const m of Object.keys(witnesses))for(const [,t] of next(s,m))if(!valid(t))witnesses[m]++;
 }
 for(const [m,n] of Object.entries(witnesses))if(!n)throw Error("undetected mutation "+m);
 return {states:seen.size,transitions:edges,spend,grants,witnesses};
}
console.log(JSON.stringify(model()));
