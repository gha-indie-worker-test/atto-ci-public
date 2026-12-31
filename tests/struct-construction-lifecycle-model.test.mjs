// Bounded abstract transition-system model; no parser/guest or general proof claim.
import test from 'node:test';
function verifyConstructionLifecycle(){
 const variants=["early-publish","double-init","early-read","missing-drop","wrong-order","repeat-drop","late-delegation"];
 const key=s=>JSON.stringify(s);
 function step(s,a,n,cap,mut=""){
  const t={phase:s.phase,frames:[...s.frames],init:[...s.init],drop:[...s.drop]};
  const top=t.frames.length-1;
  if(s.phase==="failed"){
   if(a.k!=="unwind"||top<0)return null;
   if(mut==="repeat-drop")t.drop.push(...t.init.slice().reverse());
   t.frames.pop();return t;
  }
  if(s.phase!=="building")return null;
  if(a.k==="enter"){if(t.frames.length>=cap||t.frames[top]&&mut!=="late-delegation")return null;t.frames[top]=true;t.frames.push(false);return t;}
  if(a.k==="init"){
   if(t.init.includes(a.i)&&mut!=="double-init")return null;
   t.init.push(a.i);t.frames[top]=true;return t;
  }
  if(a.k==="read"){
   if(!t.init.includes(a.i)&&mut!=="early-read")return null;
   t.frames[top]=true;return t;
  }
  if(a.k==="return"){
   if(t.init.length!==n&&mut!=="early-publish")return null;
   t.frames.pop();if(!t.frames.length)t.phase="published";return t;
  }
  if(a.k==="fail"){t.phase="failed";t.drop=mut==="missing-drop"?t.init.slice(1).reverse():mut==="wrong-order"?[...t.init]:t.init.slice().reverse();return t;}
  return null;
 }
 function violation(s,a,t,n){
  if(!t)return null;
  if(new Set(t.init).size!==t.init.length)return "double initialization";
  if(t.init.some(i=>i<0||i>=n))return "out-of-range initialization";
  if(a.k==="read"&&!s.init.includes(a.i))return "uninitialized read";
  if(a.k==="enter"&&s.frames.at(-1))return "late delegation";
  if(t.phase==="published"&&(t.init.length!==n||t.frames.length||t.drop.length))return "partial publication";
  if(t.phase==="building"&&(t.drop.length||!t.frames.length))return "invalid building state";
  if(t.phase==="failed"&&key(t.drop)!==key(t.init.slice().reverse()))return "invalid cleanup order or multiplicity";
  if(s.phase==="failed"&&key(s.drop)!==key(t.drop))return "repeated cleanup";
  return null;
 }
 function explore(n,cap,mut=""){
  const initial={phase:"building",frames:[false],init:[],drop:[]};
  const queue=[initial],seen=new Set([key(initial)]);
  const ops=[{k:"enter"},{k:"return"},{k:"fail"},{k:"unwind"},...Array.from({length:n},(_,i)=>({k:"init",i})),...Array.from({length:n},(_,i)=>({k:"read",i}))];
  let transitions=0,accepted=0;
  for(let j=0;j<queue.length;j++){const s=queue[j];for(const a of ops){transitions++;const t=step(s,a,n,cap,mut);const v=violation(s,a,t,n);if(v)return {violation:v,state:s,operation:a};if(!t)continue;accepted++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t)}}}
  return {states:seen.size,transitions,accepted};
 }
 let states=0,transitions=0,accepted=0,models=0;for(let n=0;n<=5;n++)for(let cap=1;cap<=4;cap++){let r=explore(n,cap);if(r.violation)throw Error(JSON.stringify(r));states+=r.states;transitions+=r.transitions;accepted+=r.accepted;models++;}
 const mutations={};for(const m of variants){const r=explore(3,3,m);if(!r.violation)throw Error("undetected mutant "+m);mutations[m]=r.violation;}
 return {models,states,transitions,accepted,mutations};
}
test('constructor lifecycle safety and defective controls',()=>console.log(JSON.stringify(verifyConstructionLifecycle())));
