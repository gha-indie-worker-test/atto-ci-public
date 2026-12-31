"use strict";
function verifyCertificates(){
 const machines=[];
 for(let m=0;m<16;m++)for(let f=0;f<4;f++)machines.push({rows:[[m&1,(m>>1)&1],[(m>>2)&1,(m>>3)&1]],final:[!!(f&1),!!(f&2)]});
 const predicates=[(a,b)=>a&&b,(a,b)=>a&&!b,(a,b)=>!a&&!b,(a,b)=>a!==b];
 const key=(a,b)=>a*2+b;
 const bad=(a,b,p,k)=>p(a.final[k>>1],b.final[k&1]);
 const next=(a,b,k,c)=>key(a.rows[k>>1][c],b.rows[k&1][c]);
 function produce(a,b,p,budget){
  if(!Number.isSafeInteger(budget)||budget<1)return {kind:"UNKNOWN"};
  const queue=[{k:0,w:[]}],seen=new Set([0]);
  for(let i=0;i<queue.length;i++){
   const {k,w}=queue[i];
   if(bad(a,b,p,k))return {kind:"WITNESS",word:w};
   for(const c of [0,1]){
    const n=next(a,b,k,c);
    if(!seen.has(n)){if(seen.size>=budget)return {kind:"UNKNOWN"};seen.add(n);queue.push({k:n,w:[...w,c]});}
   }
  }
  return {kind:"EMPTY",states:[...seen].sort((x,y)=>x-y)};
 }
 // Independent checker does not trust reachability producer or its worklist.
 function check(a,b,p,cert){
  if(!cert||typeof cert!=="object")return false;
  if(cert.kind==="WITNESS"){
   if(Object.keys(cert).length!==2||!Array.isArray(cert.word)||cert.word.length>3)return false;
   let x=0,y=0;
   for(const c of cert.word){if(c!==0&&c!==1)return false;x=a.rows[x][c];y=b.rows[y][c];}
   return !!p(a.final[x],b.final[y]);
  }
  if(cert.kind!=="EMPTY"||Object.keys(cert).length!==2||!Array.isArray(cert.states)||cert.states.length<1||cert.states.length>4)return false;
  const s=new Set(cert.states);
  if(s.size!==cert.states.length||!s.has(0)||cert.states.some(k=>!Number.isInteger(k)||k<0||k>3))return false;
  for(const k of s){
   const x=Math.floor(k/2),y=k%2;
   if(p(a.final[x],b.final[y]))return false;
   for(let c=0;c<2;c++)if(!s.has(2*a.rows[x][c]+b.rows[y][c]))return false;
  }
  return true;
 }
 let proofs=0,witnesses=0,empty=0,unknown=0,mutations=0,subsets=0;
 for(const a of machines)for(const b of machines)for(const p of predicates){
  const cert=produce(a,b,p,4);
  if(!check(a,b,p,cert))throw Error("valid certificate rejected");
  proofs++;
  if(cert.kind==="WITNESS")witnesses++;else empty++;
  for(let budget=0;budget<4;budget++){const c=produce(a,b,p,budget);if(c.kind==="UNKNOWN"){unknown++;if(check(a,b,p,c))throw Error("unknown certified");}else if(!check(a,b,p,c))throw Error("budget certificate invalid");}
  // Exhaust all proposed inductive invariants, not just producer output.
  for(let mask=0;mask<16;mask++){
   const states=[0,1,2,3].filter(k=>mask&(1<<k));
   if(check(a,b,p,{kind:"EMPTY",states})&&cert.kind!=="EMPTY")throw Error("false emptiness proof");
   subsets++;
  }
  const invalid=[{kind:"UNKNOWN"},{kind:"EMPTY",states:[]},{kind:"EMPTY",states:[0,0]},{kind:"EMPTY",states:[0,4]},{kind:"WITNESS",word:[2]},{kind:"WITNESS",word:[0,0,0,0]},{...cert,extra:true}];
  for(const c of invalid){if(check(a,b,p,c))throw Error("malformed certificate accepted");mutations++;}
 }
 return {proofs,witnesses,empty,unknown,subsets,mutations};
}
console.log(JSON.stringify(verifyCertificates()));
