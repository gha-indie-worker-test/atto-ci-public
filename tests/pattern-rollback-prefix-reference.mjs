import assert from 'node:assert/strict';
// Closed-form oracle: successful acquisitions form the retained prefix.
function oracle(n, mask, failure, guard) {
  const prefix=Array.from({length:n},(_,i)=>i).filter(i=>i<failure && (mask & (1<<i))!==0);
  const outcome=failure<n?'failure':guard?'commit':'guard-false';
  const releases=outcome==='commit'?[]:[...prefix].reverse();
  return {outcome,acquired:prefix,released:releases,published:outcome==='commit'?prefix:[],live:outcome==='commit'?prefix:[]};
}
// Operational reference. Each retained operand creates a distinct owner token;
// discarded operands still evaluate and can fail. No actual guest destructors.
function machine(n, mask, failure, guard, mutant='') {
  const stack=[],live=new Set(),acquired=[],released=[];
  let outcome='commit';
  for(let i=0;i<n;i++) {
    const retain=(mask & (1<<i))!==0;
    if(i===failure && !(mutant==='ignore-discard-failure'&&!retain)) {
      if(mutant==='publish-failed'&&retain){stack.push(i);live.add(i);acquired.push(i);}
      outcome='failure';break;
    }
    if(retain){assert.ok(!live.has(i));live.add(i);stack.push(i);acquired.push(i);}
  }
  if(outcome==='commit'&&!guard) outcome='guard-false';
  const published=outcome==='commit'?[...stack]:mutant==='publish-before-guard'?[...stack]:[];
  if(outcome!=='commit') {
    while(stack.length) {
      if(mutant==='leak-last'&&stack.length===1)break;
      const token=mutant==='fifo'?stack.shift():stack.pop();
      assert.ok(live.delete(token),'double release');released.push(token);
    }
  }
  return {outcome,acquired,released,published,live:[...live]};
}
const mutations=['ignore-discard-failure','publish-failed','publish-before-guard','leak-last','fifo'];
const differences=Object.fromEntries(mutations.map(x=>[x,0]));
let cases=0, commits=0, failures=0, guardFalse=0;
for(let n=0;n<=8;n++)for(let mask=0;mask<(1<<n);mask++)for(let failure=0;failure<=n;failure++)for(const guard of [false,true]) {
  const expected=oracle(n,mask,failure,guard);
  assert.deepEqual(machine(n,mask,failure,guard),expected,JSON.stringify({n,mask,failure,guard}));
  cases++;
  if(expected.outcome==='commit')commits++;
  else if(expected.outcome==='failure')failures++;
  else guardFalse++;
  for(const mutant of mutations) {
    try { assert.deepEqual(machine(n,mask,failure,guard,mutant),expected); }
    catch(e) { if(e.code!=='ERR_ASSERTION')throw e; differences[mutant]++; }
  }
}
assert.ok(Object.values(differences).every(x=>x>0));
console.log(JSON.stringify({cases,commits,failures,guardFalse,differences}));
