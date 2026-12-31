// Abstract reference model only; no Atto compiler execution claim.
import assert from 'node:assert/strict';
const events=['reserve','handoff','result','handler_failed','claim','post_result','post_ok','post_throw','revoke'];
const initial={phase:'idle',receipt:'none',handler:'idle',attempts:0,post:'none',closed:false};
function step(s,event){
 const n={...s};if(s.closed)return n;
 const revoke=()=>{n.closed=true;if(n.receipt==='pending')n.receipt='revoked';};
 switch(event){
 case 'reserve':if(s.phase==='idle'){n.phase='reserved';n.receipt='pending';}break;
 case 'handoff':if(s.phase==='reserved'){n.phase='handed';n.handler='live';}break;
 case 'result':if(s.receipt==='pending'){if(s.phase==='handed')n.receipt='settled';else revoke();}break;
 case 'handler_failed':if(s.handler==='live')n.handler='failed';break;
 case 'claim':if(s.handler==='live')n.handler='claimed';break;
 case 'post_result':if(s.phase==='handed'&&s.attempts===0&&['claimed','failed'].includes(s.handler)){n.attempts=1;n.post='in_progress';}break;
 case 'post_ok':if(s.post==='in_progress')n.post='ok';break;
 case 'post_throw':if(s.post==='in_progress'){n.post='ambiguous';revoke();}break;
 case 'revoke':revoke();break;
 }
 return n;
}
function check(s,event,n){
 assert(n.attempts<=1&&n.attempts>=s.attempts);
 if(s.closed)assert.deepEqual(n,s);
 if(s.receipt==='pending'&&n.receipt==='settled')assert.equal(s.phase,'handed');
 if(s.phase==='reserved'&&event==='result'&&!s.closed)assert(n.closed&&n.receipt==='revoked');
 if(s.handler==='failed'&&event==='claim')assert.equal(n.handler,'failed');
 if(s.post==='in_progress'&&event==='post_throw'&&!s.closed)assert(n.closed&&n.post==='ambiguous');
 if(s.receipt==='settled')assert.equal(n.receipt,'settled');
}
const seen=new Set(),queue=[initial];let transitions=0;
while(queue.length){const s=queue.shift(),key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
 for(const event of events){const n=step(s,event);check(s,event,n);transitions++;if(!seen.has(JSON.stringify(n)))queue.push(n);}}
const trace=events=>events.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
assert.equal(trace(['reserve','result']).receipt,'revoked');
assert.equal(trace(['reserve','handoff','result']).receipt,'settled');
assert.equal(trace(['reserve','handoff','claim','post_result','post_throw','post_result']).attempts,1);
assert.equal(trace(['reserve','handoff','handler_failed','claim']).handler,'failed');
assert.equal(trace(['reserve','handoff','claim','post_result','result','post_throw']).receipt,'settled');
for(const [s,e,n] of [[{...initial,phase:'reserved',receipt:'pending'},'result',{...initial,phase:'reserved',receipt:'settled'}],[{...initial,handler:'failed'},'claim',{...initial,handler:'claimed'}],[{...initial,attempts:1,post:'in_progress'},'post_result',{...initial,attempts:2,post:'in_progress'}]])assert.throws(()=>check(s,e,n));
console.log(JSON.stringify({subject:'reference_model',states:seen.size,transitions,trace_controls:5,mutation_controls:3,backend_execution:'NOT_EXECUTED'}));
