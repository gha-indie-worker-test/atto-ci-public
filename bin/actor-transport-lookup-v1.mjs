// Reference model only: one reserved receipt, transport lookup may reenter.
import assert from 'node:assert/strict';
const start={phase:'reserved',closed:false,posts:0,settlements:0,credit:1};
const events=['begin_lookup','lookup_ok','lookup_throw','lookup_noncallable','result_ok','result_error','close','invoke','post_throw'];
function step(s,e){
 const n={...s};
 if(s.closed||s.settlements)return n;
 const settle=phase=>{n.phase=phase;n.credit=0;n.settlements++;};
 switch(e){
  case 'begin_lookup':if(s.phase==='reserved')n.phase='lookup';break;
  case 'lookup_ok':if(s.phase==='lookup')n.phase='resolved';break;
  case 'lookup_throw':case 'lookup_noncallable':if(s.phase==='lookup')settle('failed');break;
  case 'result_ok':case 'result_error':
   if(s.phase==='invoked')settle(e==='result_ok'?'succeeded':'failed');
   else{n.closed=true;settle('revoked');}break;
  case 'close':n.closed=true;settle('revoked');break;
  case 'invoke':if(s.phase==='resolved'){n.phase='invoked';n.posts++;}break;
  case 'post_throw':if(s.phase==='invoked')settle('failed');break;
  default:throw Error('unknown event');
 }
 return n;
}
function verify(s,e,n){
 assert(n.posts<=1&&n.settlements<=1);assert.equal(n.credit,1-n.settlements);
 if(n.phase==='succeeded')assert.equal(n.posts,1);
 if(s.closed||s.settlements)assert.deepEqual(n,s);
 if(n.posts>s.posts)assert(s.phase==='resolved'&&e==='invoke'&&!s.closed);
 if(['reserved','lookup','resolved'].includes(s.phase)&&['result_ok','result_error'].includes(e))assert(n.closed&&n.phase==='revoked'&&n.posts===0);
 if(e==='close'&&!s.settlements)assert(n.closed&&n.credit===0&&n.posts===s.posts);
}
const seen=new Set(),queue=[start];let transitions=0;
while(queue.length){const s=queue.shift(),k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);for(const e of events){const n=step(s,e);verify(s,e,n);transitions++;if(!seen.has(JSON.stringify(n)))queue.push(n);}}
function trace(es){return es.reduce((s,e)=>{const n=step(s,e);verify(s,e,n);return n;},start);}
const prefix=['begin_lookup'];
assert.equal(trace([...prefix,'result_ok','lookup_ok','invoke']).posts,0);
assert.equal(trace([...prefix,'close','lookup_ok','invoke']).posts,0);
assert.equal(trace([...prefix,'lookup_throw','invoke']).phase,'failed');
assert.equal(trace([...prefix,'lookup_noncallable','invoke']).phase,'failed');
assert.equal(trace([...prefix,'lookup_ok','invoke','result_ok']).phase,'succeeded');
assert.equal(trace([...prefix,'lookup_ok','invoke','post_throw']).phase,'failed');
const lookup=trace(prefix),revoked=trace([...prefix,'close']);
for(const [s,e,n] of [[lookup,'result_ok',{...lookup,phase:'succeeded',credit:0,settlements:1}], [lookup,'invoke',{...lookup,phase:'invoked',posts:1}], [revoked,'invoke',{...revoked,posts:1}]])assert.throws(()=>verify(s,e,n));
console.log(JSON.stringify({subject:'reference_model',states:seen.size,transitions,trace_controls:6,mutation_controls:3,backend_execution:'NOT_EXECUTED'}));
