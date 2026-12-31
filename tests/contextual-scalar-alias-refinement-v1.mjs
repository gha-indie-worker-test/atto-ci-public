// Finite observational refinement: immutable factory objects vs scalar slots.
function verify(mutant="none"){
 // Abstract source stores immutable factory objects. Lowered implementation
 // stores scalar slots; aliasing copies slot identity, not a capture expression.
 const init={n:0,obj:[null,null,null],slots:[null,null,null],map:[-1,-1,-1]};
 const actions=["set0","set1","set2",...Array.from({length:3},(_,i)=>["bind"+i,"call"+i,...Array.from({length:3},(_,j)=>"alias"+i+j)]).flat()];
 function step(s,a){
  const t={n:s.n,obj:[...s.obj],slots:[...s.slots],map:[...s.map]};
  if(a.startsWith("set")){t.n=Number(a.at(-1));return {t}}
  const i=Number(a[a.startsWith("alias")?5:a.length-1]);
  if(a.startsWith("bind")){
   if(s.obj[i]!==null)return null;
   t.obj[i]=s.n;t.map[i]=i;t.slots[i]=s.n;return {t};
  }
  if(a.startsWith("alias")){
   const j=Number(a.at(-1));if(i===j||s.obj[i]!==null||s.obj[j]===null)return null;
   t.obj[i]=s.obj[j];t.map[i]=mutant==="wrong_alias"?i:s.map[j];
   if(mutant==="recapture_alias"){t.map[i]=i;t.slots[i]=s.n;}
   return {t};
  }
  if(s.obj[i]===null)return null;
  const expected=7*s.obj[i]+s.n;
  const actual=7*(mutant==="by_reference"?s.n:s.slots[s.map[i]])+s.n;
  return {t,expected,actual};
 }
 const key=s=>JSON.stringify(s),seen=new Map([[key(init),[]]]),q=[init];let edges=0,calls=0,denied=0;
 for(let k=0;k<q.length;k++){
  const s=q[k],trace=seen.get(key(s));
  for(const a of actions){const r=step(s,a);if(!r){denied++;continue;}edges++;
   if(a.startsWith("call")){calls++;if(r.expected!==r.actual)return {mutant,bad:"observable result differs",trace:[...trace,a],expected:r.expected,actual:r.actual};}
   const {t}=r;
   const k=key(t);if(!seen.has(k)){seen.set(k,[...trace,a]);q.push(t);}
  }
 }
 return {mutant,bad:null,states:seen.size,edges,calls,denied};
}
function run(){const baseline=verify();if(baseline.bad)throw Error(JSON.stringify(baseline));const mutants=["wrong_alias","recapture_alias","by_reference"].map(verify);if(mutants.some(x=>!x.bad))throw Error(JSON.stringify(mutants));return {baseline,mutants};}
console.log(JSON.stringify(run(),null,2));
