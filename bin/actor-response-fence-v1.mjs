// Reference model only: no compiler/runtime or guest execution claim.
import assert from 'node:assert/strict';
const events=['begin_copy','copy_ok','copy_fail','done','revoke','begin_error','finish_error','finish_turn'];
const initial={terminal:false,copying:false,claimed:false,done:false,formatting:false,receipt:'pending'};
function step(s,event){
  const n={...s};
  if(s.terminal||s.receipt!=='pending')return [n,'inert'];
  switch(event){
    case 'begin_copy':
      if(s.copying||s.claimed||s.done||s.formatting)return [n,'rejected'];
      n.copying=true;return [n,'accepted'];
    case 'copy_ok':case 'copy_fail':
      if(!s.copying)return [n,'rejected'];
      n.copying=false;n.claimed=event==='copy_ok';return [n,'accepted'];
    case 'done':
      if(s.copying||s.done||s.formatting)return [n,'rejected'];
      n.done=true;return [n,'accepted'];
    case 'revoke':
      n.terminal=true;n.copying=false;n.formatting=false;n.receipt='revoked';return [n,'accepted'];
    case 'begin_error':
      if(s.copying||s.formatting)return [n,'rejected'];
      n.formatting=true;return [n,'accepted'];
    case 'finish_error':
      if(!s.formatting)return [n,'rejected'];
      n.formatting=false;n.receipt='failed';return [n,'accepted'];
    case 'finish_turn':
      if(s.copying||s.formatting||!s.done||!s.claimed)return [n,'rejected'];
      n.receipt='succeeded';return [n,'accepted'];
    default:throw Error('unknown event');
  }
}
function check(s,event,n,result){
  if(s.terminal||s.receipt!=='pending')assert.deepEqual(n,s);
  if(n.terminal)assert.equal(n.receipt,'revoked');
  if(n.receipt==='succeeded')assert(n.claimed&&n.done&&!n.copying&&!n.terminal);
  if(n.copying)assert(!n.done&&!n.claimed&&!n.formatting);
  if(s.copying&&(event==='begin_copy'||event==='done')){assert.equal(result,'rejected');assert.deepEqual(n,s);}
  if(s.copying&&event==='copy_fail'){assert(!n.copying&&!n.claimed);assert.equal(n.receipt,'pending');}
  if(s.formatting&&event==='revoke')assert.equal(n.receipt,'revoked');
  if(s.receipt==='pending'&&n.receipt==='failed')assert(s.formatting&&event==='finish_error'&&!s.terminal);
}
const seen=new Map(),queue=[initial];let transitions=0;
while(queue.length){
  const s=queue.shift(),key=JSON.stringify(s);
  if(seen.has(key))continue;seen.set(key,s);
  for(const event of events){const [n,result]=step(s,event);check(s,event,n,result);transitions++;if(!seen.has(JSON.stringify(n)))queue.push(n);}
}
function trace(seq){let s=initial;const outcomes=[];for(const event of seq){const [n,result]=step(s,event);check(s,event,n,result);s=n;outcomes.push(result);}return [s,outcomes];}
let [s,o]=trace(['begin_copy','begin_copy','done','copy_fail','begin_copy','copy_ok','done','finish_turn']);
assert.equal(s.receipt,'succeeded');assert.deepEqual(o,['accepted','rejected','rejected','accepted','accepted','accepted','accepted','accepted']);
[s,o]=trace(['begin_error','revoke','finish_error']);assert.equal(s.receipt,'revoked');assert.equal(o.at(-1),'inert');
[s,o]=trace(['begin_copy','revoke','copy_ok','done','finish_turn']);assert.equal(s.receipt,'revoked');assert.equal(s.claimed,false);
[s,o]=trace(['begin_copy','copy_ok','done','finish_turn','finish_turn','begin_error','finish_error']);assert.equal(s.receipt,'succeeded');assert.deepEqual(o.slice(-3),['inert','inert','inert']);
[s,o]=trace(['begin_error','finish_error','finish_turn']);assert.equal(s.receipt,'failed');assert.equal(o.at(-1),'inert');
// Mutation controls demonstrate the checker actually rejects the forbidden states.
for(const [before,event,after,result] of [
  [{...initial,copying:true},'done',{...initial,copying:true,done:true},'accepted'],
  [{...initial,terminal:true,receipt:'revoked'},'finish_error',{...initial,terminal:true,receipt:'failed'},'accepted'],
  [initial,'finish_turn',{...initial,receipt:'succeeded'},'accepted']
])assert.throws(()=>check(before,event,after,result));
console.log(JSON.stringify({subject:'reference_model',states:seen.size,transitions,trace_controls:5,mutation_controls:3,backend_execution:'NOT_EXECUTED'}));
