// Bounded serialized lexical cleanup oracle: three one-shot loan IDs, LIFO,
// failed/foreign/non-top/stale release is a no-op. No runtime refinement or fairness.
function verify(){
 const check=(b,m)=>{if(!b)throw Error(m)};
 // Three distinct one-shot identities, two possible modes abstracted away.
 // All operations serialized, successful release is assumed for pop.
 const initial={phase:0,issued:0,active:0,done:0,stack:[]};
 const key=s=>JSON.stringify(s), clone=s=>JSON.parse(key(s));
 const step=(s,op,id=0,auth=true,ok=true)=>{
  const b=1<<id,n=clone(s);
  if(op==="push"){
   if(s.phase!==0||!auth||s.issued&b)return s;
   n.issued|=b;n.active|=b;n.stack.push(id);
  }else if(op==="pop"){
   if(s.phase===2||!auth||!ok||s.stack.at(-1)!==id)return s;
   n.stack.pop();n.active&=~b;n.done|=b;
  }else if(op==="unwind"){
   if(s.phase!==0)return s;n.phase=1;
  }else if(op==="finish"){
   if(s.phase===2||s.stack.length!==0)return s;n.phase=2;
  }else throw Error(op);
  return n;
 };
 const queue=[initial],seen=new Set([key(initial)]);let states=0,edges=0,denied=0,checks=0,drain=0,nonTop=0,failed=0,stale=0;
 const add=(s,n)=>{checks++;if(key(s)===key(n)){denied++;return;}edges++;if(!seen.has(key(n))){seen.add(key(n));queue.push(n)}};
 for(let k=0;k<queue.length;k++){
  const s=queue[k];states++;
  check(s.active===(s.stack.reduce((a,id)=>a|(1<<id),0)),"stack inventory");
  check(new Set(s.stack).size===s.stack.length,"duplicate");
  check((s.active&s.done)===0&&(s.active|s.done)===s.issued,"partition");
  check(s.phase!==2||s.active===0,"terminal");
  for(let id=0;id<3;id++)for(const auth of [false,true]){
   const p=step(s,"push",id,auth);add(s,p);
   if(!auth||s.phase!==0||(s.issued&(1<<id)))check(p===s,"push fail");
   for(const ok of [false,true]){
    const n=step(s,"pop",id,auth,ok);add(s,n);
    const allowed=auth&&ok&&s.phase!==2&&s.stack.at(-1)===id;
    check((n!==s)===allowed,"pop authority");
    if(allowed){check(n.active<s.active&&n.stack.length===s.stack.length-1,"progress");check(step(n,"pop",id,true,true)===n,"repeat");}
    if(auth&&ok&&s.stack.includes(id)&&s.stack.at(-1)!==id)nonTop++;
    if(auth&&!ok&&s.stack.at(-1)===id)failed++;
    if(auth&&ok&&(s.done&(1<<id)))stale++;
   }
  }
  add(s,step(s,"unwind"));add(s,step(s,"finish"));
  let n=step(s,"unwind");
  while(n.stack.length)n=step(n,"pop",n.stack.at(-1));
  n=step(n,"finish");check(n.phase===2&&n.active===0,"constructive drain");drain++;
 }
 check(nonTop&&failed&&stale,"coverage");
 return {states,edges,checks,denied,drain,nonTop,failed,stale};
}
console.log('LEXICAL_CLEANUP_MODEL_PASS '+JSON.stringify(verify()));
