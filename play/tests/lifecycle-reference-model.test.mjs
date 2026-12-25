import test from 'node:test';
import assert from 'node:assert/strict';

// Finite reference contract, not a proof of the DOM/Worker implementation.
// Completion events are classified as current or stale by their request token.
const initial = Object.freeze({phase:'idle', artifact:false, grant:false});
const events = ['edit','select','select-verified-autorun','loaded','load-failed',
  'compile','compile-and-run','compiled','compile-failed','finished','cancel',
  'termination-unconfirmed','stale-loaded','stale-compiled','stale-finished'];
const state = (phase, artifact=false, grant=false) => ({phase,artifact,grant});
function step(s,e) {
  if (e.startsWith('stale-') || s.phase==='fenced') return s;
  if (e==='termination-unconfirmed' && ['compiling','executing'].includes(s.phase)) return state('fenced');
  if (e==='edit') return state('idle');
  if (e==='cancel') return state('idle');
  if (e==='select' || e==='select-verified-autorun') return state('loading',false,e==='select-verified-autorun');
  if (s.phase==='loading') {
    if (e==='loaded') return s.grant ? state('compiling',false,true) : state('idle');
    if (e==='load-failed') return state('idle');
  }
  if (s.phase==='idle' && (e==='compile'||e==='compile-and-run')) return state('compiling',false,e==='compile-and-run');
  if (s.phase==='compiling') {
    if (e==='compiled') return s.grant ? state('executing',true) : state('idle',true);
    if (e==='compile-failed') return state('idle');
  }
  if (s.phase==='executing' && e==='finished') return state('idle',true);
  return s;
}
function invariant(s,e,n) {
  assert.ok(!n.artifact || ['idle','executing'].includes(n.phase));
  assert.ok(!n.grant || ['loading','compiling'].includes(n.phase));
  if(e.startsWith('stale-') || s.phase==='fenced') assert.deepEqual(n,s);
  if(n.phase==='executing' && s.phase!=='executing') {
    assert.equal(s.phase,'compiling'); assert.equal(e,'compiled'); assert.equal(s.grant,true);
  }
  if(s.phase==='loading' && n.phase==='compiling') {
    assert.equal(e,'loaded'); assert.equal(s.grant,true);
  }
  if(e==='edit' && s.phase!=='fenced') assert.deepEqual(n,initial);
}
function explore(transition) {
  const seen=new Set([JSON.stringify(initial)]), queue=[initial];
  let transitions=0;
  for(let i=0;i<queue.length;i++) for(const e of events) {
    const s=queue[i],n=transition(s,e); invariant(s,e,n); transitions++;
    const key=JSON.stringify(n); if(!seen.has(key)){seen.add(key);queue.push(n);}
  }
  return {states:seen.size,transitions};
}
test('closed lifecycle reference model satisfies invariants for every reachable transition',()=>{
  assert.deepEqual(explore(step),{states:8,transitions:120});
});
test('negative model checks reject stale publication, unapproved autorun and fence escape',()=>{
  for(const mutant of [
    (s,e)=>e==='stale-compiled'?state('idle',true):step(s,e),
    (s,e)=>s.phase==='loading'&&e==='loaded'?state('compiling',false,true):step(s,e),
    (s,e)=>s.phase==='fenced'&&e==='edit'?initial:step(s,e)
  ]) assert.throws(()=>explore(mutant),assert.AssertionError);
});
