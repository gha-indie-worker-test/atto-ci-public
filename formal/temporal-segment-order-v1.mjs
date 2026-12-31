// Bounded associative noncommutative concatenation monoid; independent sequential range oracle, point updates, identity/padding and half-open boundaries. Not production tree code.
// Model-only; Atto Mini excluded.
function segment(mut=""){
 const fail=m=>{throw Error(m)};let sequences=0,queries=0,updates=0;
 function make(a){let n=1;while(n<a.length)n*=2;let t=Array(2*n).fill("");for(let i=0;i<a.length;i++)t[n+i]=a[i];for(let i=n-1;i;i--)t[i]=t[2*i]+t[2*i+1];return {n,t}}
 function query(s,l,r){let a="",b="";if(mut==="inclusive"&&r<s.n)r++;for(l+=s.n,r+=s.n;l<r;l>>=1,r>>=1){if(l&1)a+=s.t[l++];if(r&1){const v=s.t[--r];b=mut==="reverse-right"?b+v:v+b}}return a+b}
 function check(a,s){for(let l=0;l<=a.length;l++)for(let r=l;r<=a.length;r++){if(query(s,l,r)!==a.slice(l,r).join(""))fail("ordered range mismatch");queries++}}
 function visit(a,n){if(a.length<n){for(const v of ["a","b"])visit([...a,v],n);return}sequences++;let s=make(a);check(a,s);for(let i=0;i<n;i++){let v=a.slice();v[i]="X";let t=s.t.slice();let k=s.n+i;t[k]="X";for(k>>=1;k;k>>=1)t[k]=mut==="stale-parent"?t[k]:t[2*k]+t[2*k+1];check(v,{n:s.n,t});updates++}}
 for(let n=0;n<=7;n++)visit([],n);
 return {sequences,queries,updates}
}
const baseline=segment();
if(JSON.stringify(baseline)!=="{\"sequences\":255,\"queries\":55045,\"updates\":1538}")throw Error("coverage changed");
for(const mutant of ["inclusive","reverse-right","stale-parent"]){let detected=false;try{segment(mutant)}catch(e){if(!["ordered range mismatch"].includes(e.message))throw e;detected=true}if(!detected)throw Error("undetected "+mutant);}
console.log(JSON.stringify({...baseline,mutations:3}));
