// Bounded balanced interval tree with max-end pruning, duplicate identities and half-open overlap oracle. No dynamic balancing or ownership proof.
// Model-only; Atto Mini excluded.
function interval(mut=""){
 const fail=m=>{throw Error(m)};const pool=[];for(let a=-2;a<=2;a++)for(let b=a+1;b<=3;b++)pool.push([a,b]);let trees=0,queries=0,prunes=0;
 function build(a){if(!a.length)return null;let i=Math.floor(a.length/2),left=build(a.slice(0,i)),right=build(a.slice(i+1)),v=a[i];return {v,left,right,max:Math.max(v[1],left?.max??-Infinity,right?.max??-Infinity)}}
 function query(t,a,b,out){if(!t)return;if(t.max<=a){prunes++;return}if(mut==="bad-left"&&t.v[0]>=b)return;query(t.left,a,b,out);
  if((mut==="touching"?t.v[0]<=b:t.v[0]<b)&&t.v[1]>a)out.push(t.v[2]);
  if(mut==="bad-right"?t.v[1]<b:t.v[0]<b)query(t.right,a,b,out);
 }
 function visit(ids,start,n){if(ids.length<n){for(let i=start;i<pool.length;i++)visit([...ids,i],i,n);return}
 const values=ids.map((p,i)=>[...pool[p],i]).sort((a,b)=>a[0]-b[0]||a[2]-b[2]),tree=build(values);trees++;
 for(let a=-3;a<=3;a++)for(let b=a+1;b<=4;b++){let actual=[];query(tree,a,b,actual);const expect=values.filter(v=>v[0]<b&&v[1]>a).map(v=>v[2]);if(JSON.stringify(actual)!==JSON.stringify(expect))fail("interval oracle mismatch");queries++}}
 for(let n=0;n<=4;n++)visit([],0,n);if(!prunes)fail("vacuous");return {trees,queries,prunes}
}
const baseline=interval();
if(JSON.stringify(baseline)!=="{\"trees\":3876,\"queries\":108528,\"prunes\":32146}")throw Error("coverage changed");
for(const mutant of ["touching","bad-left","bad-right"]){let detected=false;try{interval(mutant)}catch(e){if(!["interval oracle mismatch"].includes(e.message))throw e;detected=true}if(!detected)throw Error("undetected "+mutant);}
console.log(JSON.stringify({...baseline,mutations:3}));
