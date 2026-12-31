// Bounded split runtime callback/local ledger commit model.
function verify(){
 const init={a:[0,0],p:[0,0],r:0},key=JSON.stringify,check=(x,m)=>{if(!x)throw Error(m)};
 const ops=[];for(let i=0;i<2;i++)for(const op of ["reserve","refund","commit","failed-callback"])ops.push({i,op});
 function step(s,{i,op},mut=""){
  const n=JSON.parse(key(s));
  if(op==="commit"){if(!s.p[i])return null;n.a[i]+=s.p[i];n.p[i]=0;return n;}
  if(s.p[i]&&mut!=="overlap")return null;
  if(op==="failed-callback"){if(mut==="failed-charge")n.r++;return n;}
  if(op==="reserve"){if(s.a[i]===3||(s.r===4&&mut!=="no-global-guard"))return null;n.r++;n.p[i]=1;return n;}
  if(op==="refund"){if(!s.a[i])return null;n.r--;n.p[i]=-1;return n;}
  return null;
 }
 const q=[init],seen=new Set([key(init)]),mutants={"overlap":0,"failed-charge":0,"no-global-guard":0};let checks=0,accepted=0,settled=0,pending=0;
 for(let k=0;k<q.length;k++){const s=q[k];for(const a of ops){checks++;const n=step(s,a);
 if(n){accepted++;check(n.r===n.a[0]+n.a[1]+n.p[0]+n.p[1],"aggregate conservation");check(n.r>=0&&n.r<=4,"runtime cap");for(let i=0;i<2;i++){check(n.a[i]>=0&&n.a[i]<=3,"actor bound");check(n.a[i]+n.p[i]>=0&&n.a[i]+n.p[i]<=3,"postcommit actor bound");}
 if(n.p.some(x=>x!==0))pending++;else{settled++;check(n.r===n.a[0]+n.a[1],"quiescent equality");}
 const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 for(const m of Object.keys(mutants)){const x=step(s,a,m);if(x&&key(x)!==key(n)&&(x.r!==x.a[0]+x.a[1]+x.p[0]+x.p[1]||x.r<0||x.r>4||x.a.some((v,i)=>v+x.p[i]<0||v+x.p[i]>3)))mutants[m]++;}
 }}
 check(Object.values(mutants).every(x=>x>0),"controls");
 return {states:seen.size,checks,accepted,pending,settled,mutants,scope:"two actors, unit charges, actor cap 3, runtime cap 4; callback success and local commit separated, per-actor gate assumed, callback failures atomic; not weak-memory or production refinement"};
}
console.log(JSON.stringify(verify()));
