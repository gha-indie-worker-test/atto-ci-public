// Bounded reference model, not backend execution or allocator evidence.
import assert from 'node:assert/strict';
const events=['reserve','begin_bind','bind_ok','bind_fail','close','detach_fail','release','retain'];
const initial={closed:false,grants:0,binding:'none',pins:0,owner:true};
function step(s,e){
 const n={...s};
 if(e==='close'){n.closed=true;n.grants=0;n.binding='none';}
 else if(e==='release'&&s.pins>0)n.pins--;
 else if(!s.closed){
  if(e==='reserve'&&s.grants<2)n.grants++;
  if(e==='retain'&&s.pins<2)n.pins++;
  if(e==='begin_bind'&&s.binding==='none')n.binding='pending';
  if(e==='bind_ok'&&s.binding==='pending')n.binding='live';
  if(e==='bind_fail'&&s.binding==='pending')n.binding='none';
 }
 if(n.closed&&n.pins===0)n.owner=false;
 return n;
}
function check(s,e,n){
 assert(n.grants>=0&&n.grants<=2&&n.pins>=0&&n.pins<=2);
 if(n.closed)assert(n.grants===0&&n.binding==='none');
 if(n.pins>0)assert(n.owner);
 if(n.closed&&n.pins===0)assert(!n.owner);
 if(s.closed)assert(n.closed&&n.pins<=s.pins);
 if(e==='detach_fail')assert.deepEqual(n,s);
 if(e==='bind_fail'&&s.binding==='pending')assert.equal(n.binding,'none');
}
const seen=new Set(),queue=[initial];let transitions=0;
while(queue.length){
 const s=queue.shift(),key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
 for(const e of events){const n=step(s,e);check(s,e,n);transitions++;if(!seen.has(JSON.stringify(n)))queue.push(n);}
}
const trace=events=>events.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
assert.equal(trace(['reserve','retain','begin_bind','bind_ok','close','detach_fail']).grants,0);
assert(trace(['retain','close','detach_fail']).owner);
assert(!trace(['retain','close','release']).owner);
assert.equal(trace(['begin_bind','bind_fail','begin_bind','bind_ok']).binding,'live');
assert.equal(trace(['begin_bind','close','bind_ok','reserve']).binding,'none');
const pin=trace(['retain','close']),pending=trace(['begin_bind']);
for(const [s,e,n] of [[pin,'reserve',{...pin,grants:1}],[pin,'detach_fail',{...pin,owner:false}],[pending,'bind_fail',{...pending,binding:'live'}]])assert.throws(()=>check(s,e,n));
console.log(JSON.stringify({subject:'reference_model',states:seen.size,transitions,trace_controls:5,mutation_controls:3,backend_execution:'NOT_EXECUTED'}));
