// Bounded checked leaf and aggregate update; independent recomputation oracle, including late overflow rollback. Tiny signed [-8,7] domain and exact small-integer arithmetic; not a machine-width or production implementation proof.
// Model-only; Atto Mini excluded.
function fenwick(mut=""){
 const MIN=-8,MAX=7,ok=x=>x>=MIN&&x<=MAX,eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),fail=m=>{throw Error(m)};
 function build(a){const t=[0];for(let i=1;i<=a.length;i++){let l=i-(i&-i);t.push(a.slice(l,i).reduce((x,y)=>x+y,0))}return t}
 function update(s,i,d){const a=s.a.slice(),t=s.t.slice(),n=a.length;const v=a[i]+d;const changes=[];
  if(!ok(v))return {a,t,success:false};
  for(let k=i+1;k<=n;k+=k&-k){let x=t[k]+d;if(!ok(x))return {a,t,success:false};changes.push([k,x]);if(mut==="partial")t[k]=x;if(mut==="skip-parent")break;}
  a[i]=v;for(const [k,x] of changes)t[k]=x;return {a,t,success:true}
 }
 let cases=0,rollbacks=0,commits=0,lateFailure=0,queries=0;
 function visit(a,n){if(a.length<n){for(const x of [-4,-2,0,2,4])visit([...a,x],n);return}
 const t=build(a);if(t.some(x=>!ok(x)))return;
 for(let i=0;i<n;i++)for(const d of [-4,-2,-1,0,1,2,4]){
  const next=a.slice();next[i]+=d;const exp=build(next);const success=ok(next[i])&&exp.every(ok);const r=update({a,t},i,d);cases++;
  if(r.success!==success||!eq(r.a,success?next:a)||!eq(r.t,success?exp:t))fail("transaction refinement");
  if(success){commits++;for(let end=0;end<=n;end++){let sum=0;for(let k=end;k>0;k-=k&-k)sum+=r.t[k];if(sum!==r.a.slice(0,end).reduce((x,y)=>x+y,0))fail("prefix");queries++}}
  else{rollbacks++;let good=0;for(let k=i+1;k<=n;k+=k&-k){if(!ok(t[k]+d)){if(good)lateFailure++;break;}good++;}}
 }}
 for(let n=1;n<=5;n++)visit([],n);
 if(!commits||!rollbacks||!lateFailure)fail("vacuous");
 return {cases,commits,rollbacks,lateFailure,queries}
}
const baseline=fenwick();
if(JSON.stringify(baseline)!=="{\"cases\":106421,\"commits\":95746,\"rollbacks\":10675,\"lateFailure\":5382,\"queries\":556086}")throw Error("coverage changed");
for(const mutant of ["partial","skip-parent"]){let detected=false;try{fenwick(mutant)}catch(e){if(!["transaction refinement"].includes(e.message))throw e;detected=true}if(!detected)throw Error("undetected "+mutant);}
console.log(JSON.stringify({...baseline,mutations:2}));
