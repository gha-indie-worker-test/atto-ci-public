import test from 'node:test';
import assert from 'node:assert/strict';
// Bounded MODEL_ONLY simulation of preflight then exclusively owned relocation.
// Items have unique identities; null is an unoccupied slot. No implementation,
// allocator, destructor, or concurrent linearizability claim.
function insert(state,k,item,mutant=''){
  const {slots,n}=state;
  if (!Number.isInteger(k)||k<0||k>n||n>=slots.length){
    if(mutant==='write-before-check'&&slots.length)slots[0]=item;
    return false;
  }
  if(mutant==='forward-insert'){for(let i=k;i<n;i++)slots[i+1]=slots[i];}
  else for(let i=n-1;i>=k;i--)slots[i+1]=slots[i];
  slots[k]=item;state.n=n+1;return true;
}
function remove(state,k,mutant=''){
  const {slots,n}=state;
  if(!Number.isInteger(k)||k<0||k>=n)return false;
  if(mutant==='backward-delete'){for(let i=n-1;i>k;i--)slots[i-1]=slots[i];}
  else for(let i=k+1;i<n;i++)slots[i-1]=slots[i];
  if(mutant!=='stale-tail')slots[n-1]=null;
  state.n=n-1;return true;
}
function run(mutant=''){
  let checks=0, rejected=0;
  for(let cap=0;cap<=8;cap++)for(let n=0;n<=cap;n++){
    const original=Array.from({length:n},(_,i)=>i);
    const initial={n,slots:[...original,...Array(cap-n).fill(null)]};
    for(const k of [-1,0.5,NaN,...Array.from({length:cap+2},(_,i)=>i)]){
      for(const operation of ['insert','delete']){
        const state=structuredClone(initial), expected=original.slice();
        const valid=Number.isInteger(k)&&k>=0&&(operation==='insert'?k<=n&&n<cap:k<n);
        if(valid){if(operation==='insert')expected.splice(k,0,99);else expected.splice(k,1);}
        const result=operation==='insert'?insert(state,k,99,mutant):remove(state,k,mutant);
        assert.equal(result,valid);
        assert.equal(state.n,expected.length);
        assert.deepEqual(state.slots,[...expected,...Array(cap-expected.length).fill(null)]);
        if(!valid){assert.deepEqual(state,initial);rejected++;}
        checks++;
      }
    }
  }
  // Bounded sequences, using a reference splice model at every transition.
  for(let cap=0;cap<=3;cap++){
    const start={n:0,slots:Array(cap).fill(null)};
    function walk(state,reference,depth){
      if(depth===4)return;
      for(let k=-1;k<=cap+1;k++)for(const op of ['insert','delete']){
        const next=structuredClone(state),want=reference.slice();
        const valid=k>=0&&(op==='insert'?k<=want.length&&want.length<cap:k<want.length);
        if(valid){if(op==='insert')want.splice(k,0,100+depth);else want.splice(k,1);}
        assert.equal(op==='insert'?insert(next,k,100+depth,mutant):remove(next,k,mutant),valid);
        assert.equal(next.n,want.length);
        assert.deepEqual(next.slots,[...want,...Array(cap-want.length).fill(null)]);
        if(!valid){assert.deepEqual(next,state);rejected++;}
        checks++;walk(next,want,depth+1);
      }
    }
    walk(start,[],0);
  }
  return {checks,rejected};
}
test('bounded edit sequences preserve capacity rejection and slot identities',()=>{
  const r=run();assert.ok(r.checks>10000);assert.ok(r.rejected>1000);
  console.log('TEMPORAL_EDIT_MODEL '+JSON.stringify(r));
});
test('mutations are rejected by the independent splice oracle',()=>{
  for(const mutant of ['write-before-check','forward-insert','backward-delete','stale-tail']){
    assert.throws(()=>run(mutant),{name:'AssertionError'},mutant);
  }
});
