// Independent bounded oracle: select the largest unused remainder by linear search.
// Initialization-only capacity planning; no live resizing, scheduling or memory model.
function oracle(total,weights,mode="correct"){
 const n=weights.length,w=weights.some(x=>x!==0)?weights:weights.map(()=>1);
 const d=w.reduce((a,b)=>a+b,0),extra=total-n;
 const floor=w.map(x=>Math.floor(extra*x/d)),rem=w.map(x=>extra*x%d);
 const c=floor.map(x=>x+1),used=new Set();
 const left=total-c.reduce((a,b)=>a+b,0);
 for(let step=0;step<left;step++){
  let k=-1;
  for(let i=0;i<n;i++)if(!used.has(i)&&(k===-1||rem[i]>rem[k]||mode==="reverse-tie"&&rem[i]===rem[k]))k=i;
  if(mode!=="drop-remainder")c[k]++;
  if(mode!=="duplicate-award")used.add(k);
 }
 return c;
}
function valid(total,weights,c){
 const n=weights.length,w=weights.some(x=>x!==0)?weights:weights.map(()=>1);
 const d=w.reduce((a,b)=>a+b,0),extra=total-n;
 const floor=w.map(x=>Math.floor(extra*x/d)),rem=w.map(x=>extra*x%d);
 if(c.reduce((a,b)=>a+b,0)!==total||c.some((x,i)=>x!==floor[i]+1&&x!==floor[i]+2))return false;
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(c[i]===floor[i]+2&&c[j]===floor[j]+1&&(rem[i]<rem[j]||rem[i]===rem[j]&&i>j))return false;
 return true;
}
let cases=0,digest=2166136261;
const mutations=["reverse-tie","drop-remainder","duplicate-award"],witness={};
for(let n=1;n<=4;n++)for(let code=0;code<4**n;code++){
 const weights=Array.from({length:n},(_,i)=>(code>>(2*i))&3);
 for(let total=n;total<=n+12;total++){
  const c=oracle(total,weights);if(!valid(total,weights,c))throw Error("oracle");
  for(const x of c)digest=Math.imul(digest^x,16777619)>>>0;
  for(const mode of mutations)if(!witness[mode]&&!valid(total,weights,oracle(total,weights,mode)))witness[mode]={total,weights};
  cases++;
 }
}
if(mutations.some(m=>!witness[m]))throw Error("mutation controls");
console.log(JSON.stringify(witness));
console.log("WEIGHTED_CAPACITY_PASS cases="+cases+" digest="+digest.toString(16).padStart(8,"0"));
