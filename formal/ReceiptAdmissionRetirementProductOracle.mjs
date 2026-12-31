// Independent product oracle for the bounded atomic receipt model.
// Every local phase is monotonic; duplicate callbacks stutter.
// Conditional progress only: external completion and fair scheduling are assumed.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
const graphs={
 open:{U:["P"],P:["S","F"],S:["Cs"],F:["Cf"],Cs:["Cs"],Cf:["Cf"]},
 closed:{U:[],P:["S","F"],S:["Rs"],F:["Rf"],Rs:["Rs"],Rf:["Rf"],Cs:["Cs"],Cf:["Cf"]},
 published:{U:[],S:["Rs"],F:["Rf"],Rs:["Rs"],Rf:["Rf"],Cs:["Cs"],Cf:["Cf"]}
};
const rankLocal={U:0,P:1,S:2,F:2,Rs:3,Rf:3,Cs:3,Cf:3};
const rank=([g,ss])=>(g==="open"?0:g==="closed"?1:2)+ss.reduce((a,s)=>a+rankLocal[s],0);
function formula(n){
 return {states:6**n+8**n+7**n,edges:7*n*6**(n-1)+6**n+8*n*8**(n-1)+7**n+6*n*7**(n-1),stutters:2*n*6**(n-1)+4*n*8**(n-1)+4*n*7**(n-1),publishedStates:7**n,dead:0};
}
function enumerate(n){
 const start=["open",Array(n).fill("U")],queue=[start],seen=new Set([JSON.stringify(start)]);
 let edges=0,stutters=0,publishedStates=0,dead=0;
 for(let i=0;i<queue.length;i++){
   const [g,ss]=queue[i],before=JSON.stringify(queue[i]);if(g==="published")publishedStates++;
   const successors=[];
   ss.forEach((s,j)=>{for(const ns of graphs[g][s]){const t=ss.slice();t[j]=ns;successors.push([g,t]);}});
   if(g==="open")successors.push(["closed",ss]);
   if(g==="closed"&&!ss.includes("P"))successors.push(["published",ss]);
   let progress=0;
   for(const t of successors){
     edges++;const k=JSON.stringify(t);
     if(k===before){stutters++;continue;}
     progress++;assert.ok(rank(t)>rank(queue[i])&&rank(t)<=3*n+2,"progress rank");
     if(!seen.has(k)){seen.add(k);queue.push(t);}
   }
   if(!progress&&g!=="published")dead++;
 }
 return {states:seen.size,edges,stutters,publishedStates,dead};
}
const results=[];
for(let n=1;n<=5;n++){const actual=enumerate(n);assert.deepEqual(actual,formula(n));results.push({n,...actual,maxRank:3*n+2});}
const original=JSON.parse(execFileSync(process.execPath,[new URL("./ReceiptAdmissionRetirementReference.mjs",import.meta.url).pathname],{encoding:"utf8",timeout:60000}));
assert.deepEqual(original.baseline,formula(3));
console.log(JSON.stringify({results,scope:"independent product oracle; conditional progress, not runtime liveness"}));
