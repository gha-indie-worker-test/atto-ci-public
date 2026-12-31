// Abstract actor receipt scheduling reference; no backend execution evidence.
import assert from 'node:assert/strict';
const initial={ready:false,closed:false,phase:'none',posted:0,settlements:0,credit:0};
const events=['reserve','ready','observer','dispatch','result_ok','result_error','post_fail','close'];
function step(s,event){
 const n={...s};
 if(s.closed)return n;
 switch(event){
  case 'reserve':if(s.phase==='none'){n.phase='reserved';n.credit=1;}break;
  case 'ready':n.ready=true;break;
  case 'observer':break; // observation cannot acquire scheduling authority
  case 'dispatch':if(s.ready&&s.phase==='reserved'){n.phase='posted';n.posted++;}break;
  case 'result_ok':case 'result_error':case 'post_fail':
   if(s.phase==='posted'){n.phase=event==='result_ok'?'succeeded':'failed';n.credit=0;n.settlements++;}break;
  case 'close':n.closed=true;if(s.credit){n.credit=0;n.phase='revoked';n.settlements++;}break;
  default:throw Error('unknown event');
 }
 return n;
}
function verify(s,event,n){
 assert(n.credit===0||n.credit===1);assert(n.posted<=1&&n.settlements<=1);
 assert.equal(n.credit,Number(n.phase==='reserved'||n.phase==='posted'));
 if(n.phase==='succeeded'||n.phase==='failed')assert.equal(n.posted,1);
 if(s.closed||event==='observer')assert.deepEqual(n,s);
 if(event==='dispatch'&&(!s.ready||s.phase!=='reserved'))assert.deepEqual(n,s);
 if(s.phase==='reserved'&&['result_ok','result_error','post_fail'].includes(event))assert.deepEqual(n,s);
 if(n.closed)assert.equal(n.credit,0);
 if(s.settlements){assert.equal(n.phase,s.phase);assert.equal(n.settlements,s.settlements);}
}
const seen=new Set(),queue=[initial];let transitions=0;
while(queue.length){const s=queue.shift(),key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
 for(const event of events){const n=step(s,event);verify(s,event,n);transitions++;if(!seen.has(JSON.stringify(n)))queue.push(n);}}
const trace=seq=>seq.reduce((s,e)=>{const n=step(s,e);verify(s,e,n);return n;},initial);
assert.equal(trace(['reserve','observer','result_ok','ready','dispatch','result_ok']).phase,'succeeded');
assert.equal(trace(['ready','reserve','observer','close','dispatch']).phase,'revoked');
assert.equal(trace(['reserve','ready','dispatch','post_fail']).phase,'failed');
assert.equal(trace(['reserve','ready','dispatch','result_error','result_ok']).settlements,1);
assert.equal(trace(['reserve','close','ready','dispatch']).posted,0);
const reserved=trace(['reserve','ready']);
for(const [s,event,n] of [[reserved,'observer',{...reserved,phase:'succeeded',credit:0,settlements:1}],
 [reserved,'result_ok',{...reserved,phase:'succeeded',credit:0,settlements:1}],
 [trace(['reserve','close']),'dispatch',{...trace(['reserve','close']),posted:1}],
 [trace(['reserve','ready','dispatch','result_ok']),'result_ok',{...trace(['reserve','ready','dispatch','result_ok']),settlements:2}]])assert.throws(()=>verify(s,event,n));
console.log(JSON.stringify({subject:'reference_model',states:seen.size,transitions,trace_controls:5,mutation_controls:4,backend_execution:'NOT_EXECUTED'}));
