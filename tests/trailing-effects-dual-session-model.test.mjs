// Par-inspired restricted two-endpoint duality model.
// Finite linear protocols; one owner per endpoint; FIFO buffers of 1..3.
// No recursion, delegation, external effects, multiple sessions or cancellation.
// No general scheduler fairness or compiler refinement claim.
import test from 'node:test';
import assert from 'node:assert/strict';
function sessionExplore(directions,capacity,mutant="none"){
 const left=directions.map((d,i)=>({kind:d?"send":"recv",tag:i}));
 const right=left.map(x=>({kind:x.kind==="send"?"recv":"send",tag:x.tag}));
 if(mutant==="same-direction")right[0].kind=left[0].kind;
 if(mutant==="wrong-tag")right[0].tag=left.length;
 const init={pc:[0,0],queues:[[],[]]},q=[{s:init,trace:[]}],seen=new Set([JSON.stringify(init)]);let edges=0,terminal=0;
 for(let i=0;i<q.length;i++){
  const {s,trace}=q[i],done=s.pc.every(p=>p===left.length),next=[];
  if(done){if(s.queues.some(x=>x.length))return {states:seen.size,edges,terminal,violation:"unconsumed messages",trace};terminal++;continue;}
  for(let e=0;e<2;e++){
   const op=[left,right][e][s.pc[e]];
   if(!op)continue;
   const dest=op.kind==="send"?e:1-e,buf=s.queues[dest];
   if(op.kind==="send"?buf.length>=capacity:buf[0]!==op.tag)continue;
   const t={pc:s.pc.slice(),queues:s.queues.map(x=>x.slice())};t.pc[e]++;
   if(op.kind==="send")t.queues[dest].push(op.tag);else t.queues[dest].shift();
   next.push([`endpoint ${e} ${op.kind} ${op.tag}`,t]);
  }
  if(next.length===0)return {states:seen.size,edges,terminal,violation:"nonterminal stuck",trace};
  for(const [label,t] of next){edges++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,label]});}}
 }
 return {states:seen.size,edges,terminal,violation:null};
}
function auditSessions(){
 let worlds=0,states=0,edges=0,terminals=0;
 for(let n=1;n<=6;n++)for(let mask=0;mask<(1<<n);mask++)for(let cap=1;cap<=3;cap++){
  const r=sessionExplore(Array.from({length:n},(_,i)=>Boolean(mask&(1<<i))),cap);
  if(r.violation||r.terminal===0)throw Error("dual protocol failed "+JSON.stringify({n,mask,cap,r}));
  worlds++;states+=r.states;edges+=r.edges;terminals+=r.terminal;
 }
 const controls=["same-direction","wrong-tag"].map(mutant=>({mutant,...sessionExplore([false,true],1,mutant)}));
 if(controls.some(c=>!c.violation))throw Error("mutant survived");
 return {worlds,states,edges,terminals,controls};
}
test('dual linear finite protocols have no nonterminal stuck state',()=>{
 const r=auditSessions();
 assert.equal(r.worlds,378);
 assert.ok(r.terminals>0);
 assert.equal(r.controls.length,2);
});
