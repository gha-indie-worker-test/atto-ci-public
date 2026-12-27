// Bounded abstract lexical resource cleanup contract for sole-default
// procedural select. The selected default is one ordinary lexical block.
// Model traces are not observations of the real compiler or scheduler.
import assert from 'node:assert/strict';
const alphabet=['open','close','suspend','resume','return','timeout','fallthrough'];
const initial={phase:'running',stack:[],opened:0,closed:[],outcome:null};
function step(s,op,mutant){
 const t={...s,stack:[...s.stack],closed:[...s.closed]};
 if(s.phase==='done')return t;
 if(op==='timeout'||(s.phase==='running'&&(op==='return'||op==='fallthrough'))){
  t.phase='done';t.outcome=op;
  if(mutant==='skip-timeout-cleanup'&&op==='timeout')return t;
  const cleanup=mutant==='fifo-cleanup'?t.stack.splice(0):t.stack.splice(0).reverse();
  t.closed.push(...cleanup);return t;
 }
 if(s.phase==='suspended'){
  if(op==='resume')t.phase='running';
  else if(mutant==='run-while-suspended'&&op==='open'&&s.opened<3){t.stack.push(++t.opened);}
  return t;
 }
 if(op==='open'&&s.opened<3)t.stack.push(++t.opened);
 if(op==='close'&&s.stack.length)t.closed.push(t.stack.pop());
 if(op==='suspend')t.phase='suspended';
 return t;
}
function explore(mutant='none'){
 const key=s=>JSON.stringify(s),q=[[initial,[]]],seen=new Set([key(initial)]);
 let transitions=0,timeout=false,returned=false,fallthrough=false,nested=false;
 for(let i=0;i<q.length;i++){
  const [s,trace]=q[i];
  if(s.phase==='done'){
   timeout ||= s.outcome==='timeout';returned ||= s.outcome==='return';fallthrough ||= s.outcome==='fallthrough';
   if(s.stack.length)return {violation:'skip-timeout-cleanup',trace};
  }
  if(s.stack.length===3)nested=true;
  for(const op of alphabet){
   transitions++;const t=step(s,op,mutant),path=[...trace,op];
   const ids=[...t.stack,...t.closed].sort((a,b)=>a-b);
   assert.deepEqual(ids,Array.from({length:t.opened},(_,i)=>i+1));
   if(s.phase==='suspended'&&op!=='resume'&&op!=='timeout'&&key(t)!==key(s))return {violation:'run-while-suspended',trace:path};
   if(t.phase==='done'&&s.phase!=='done'){
    if(t.stack.length)return {violation:'skip-timeout-cleanup',trace:path};
    const expected=[...s.closed,...s.stack.slice().reverse()];
    if(JSON.stringify(t.closed)!==JSON.stringify(expected))return {violation:'fifo-cleanup',trace:path};
   }
   if(s.phase==='done')assert.equal(key(t),key(s));
   if(!seen.has(key(t))){seen.add(key(t));q.push([t,path]);}
  }
 }
 assert.ok(timeout&&returned&&fallthrough&&nested);
 return {states:seen.size,transitions};
}
const r=explore();assert.equal(r.violation,undefined);
console.log('SCOPED_DEFAULT_CLEANUP_MODEL_PASS',JSON.stringify(r));
for(const m of ['skip-timeout-cleanup','fifo-cleanup','run-while-suspended']){
 const r=explore(m);assert.equal(r.violation,m);
 console.log('SCOPED_DEFAULT_CLEANUP_MUTANT_REJECTED',m,r.trace.join(' -> '));
}
