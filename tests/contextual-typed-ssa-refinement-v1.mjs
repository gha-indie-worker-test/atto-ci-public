// Finite typed SSA snapshot refinement model; not actual native compilation.
function verify(mutant="none"){
 // source-level int and bool variables, two immutable context bindings,
 // bounded SSA slots. Values are tagged: 0,1 ints; 2,3 bools.
 const init={src:[-1,-1],cap:[null,null],slots:[],env:[-1,-1],alias:[null,null]};
 const actions=[...Array.from({length:2},(_,i)=>Array.from({length:4},(_,v)=>["let",i,v])).flat(),...Array.from({length:2},(_,i)=>Array.from({length:4},(_,v)=>["set",i,v])).flat(),["bind",0],["bind",1],["alias",0,1],["alias",1,0],["invoke",0],["invoke",1]];
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),key=s=>JSON.stringify(s);
 function step(s,[op,i,v]){
  const t={src:[...s.src],cap:[...s.cap],slots:[...s.slots],env:[...s.env],alias:[...s.alias]};
  let srcOK=false,irOK=false,srcResult=null,irResult=null;
  if(op==="let"||op==="set"){
   srcOK=(op==="let"?s.src[i]<0:s.src[i]>=0&&(s.src[i]<2)===(v<2))&&s.slots.length<5;
   const old=s.slots[s.env[i]];
   irOK=(op==="let"?s.env[i]<0:s.env[i]>=0&&(mutant==="type_erasure"||(old<2)===(v<2)))&&s.slots.length<5;
   if(srcOK)t.src[i]=v;
   if(irOK){if(mutant==="overwrite"&&op==="set")t.slots[s.env[i]]=v;else{t.env[i]=s.slots.length;t.slots.push(v)}}
  }else if(op==="bind"){
   srcOK=s.cap[i]===null&&s.src[0]>=0&&s.src[0]<2&&s.src[1]>=2;
   irOK=s.alias[i]===null&&s.env[0]>=0&&s.slots[s.env[0]]<2&&s.env[1]>=0&&s.slots[s.env[1]]>=2;
   if(srcOK)t.cap[i]=[...s.src];
   if(irOK)t.alias[i]=[...s.env];
  }else if(op==="alias"){
   srcOK=s.cap[i]===null&&s.cap[v]!==null;
   irOK=s.alias[i]===null&&s.alias[v]!==null;
   if(srcOK)t.cap[i]=s.cap[v];
   if(irOK)t.alias[i]=mutant==="recapture"?[...s.env]:s.alias[v];
  }else{
   srcOK=s.cap[i]!==null;irOK=s.alias[i]!==null;
   if(srcOK)srcResult=s.cap[i];
   if(irOK)irResult=s.alias[i].map(j=>s.slots[j]);
  }
  if(srcOK!==irOK)return {bad:"admission/type mismatch"};
  if(!srcOK)return null;
  if(!same(srcResult,irResult))return {bad:"invocation mismatch",srcResult,irResult};
  for(let j=0;j<2;j++){
   if(t.src[j]>=0&&t.slots[t.env[j]]!==t.src[j])return {bad:"local environment mismatch"};
   if(t.cap[j]!==null&&!same(t.cap[j],t.alias[j].map(k=>t.slots[k])))return {bad:"capture identity mismatch"};
  }
  if((op==="bind"||op==="alias"||op==="invoke")&&t.slots.length!==s.slots.length)return {bad:"factory allocates slots"};
  return {t};
 }
 const q=[init],seen=new Map([[key(init),[]]]);let edges=0,denied=0,calls=0;
 for(let k=0;k<q.length;k++){const s=q[k],trace=seen.get(key(s));for(const a of actions){const r=step(s,a);if(!r){denied++;continue;}edges++;if(r.bad)return {mutant,bad:r.bad,trace:[...trace,a],states:seen.size};if(a[0]==="invoke")calls++;const k=key(r.t);if(!seen.has(k)){seen.set(k,[...trace,a]);q.push(r.t)}}}
 return {mutant,bad:null,states:seen.size,edges,denied,calls};
}
function run(){const baseline=verify();const mutations=["type_erasure","overwrite","recapture"].map(verify);if(baseline.bad||mutations.some(m=>!m.bad))throw Error(JSON.stringify({baseline,mutations}));return {baseline,mutations}}
console.log(JSON.stringify(run(),null,2));
