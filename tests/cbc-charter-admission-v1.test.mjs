import test from 'node:test';
import assert from 'node:assert/strict';
// Finite policy oracle only; not a compiler or authenticated receipt verifier.
function admit({baseline, phase, required, proof, sameInput, supported, elide}) {
  if (!baseline || !phase || !supported) return false;
  const established = proof === 'proved' && sameInput;
  return (!required || established) && (!elide || established);
}
test('CBC admission matrix', () => {
  let checked=0;
  for (const baseline of [false,true]) for (const phase of [false,true])
  for (const required of [false,true]) for (const proof of ['proved','unknown','timeout','refuted'])
  for (const sameInput of [false,true]) for (const supported of [false,true])
  for (const elide of [false,true]) {
    const expected = baseline && phase && supported &&
      (!(required || elide) || (sameInput && proof === 'proved'));
    assert.equal(admit({baseline,phase,required,proof,sameInput,supported,elide}),expected);
    checked++;
  }
  assert.equal(checked,256);
});
test('negative controls: stale proof, unsupported and missing safety', () => {
 const base={baseline:true,phase:true,required:true,proof:'proved',sameInput:true,supported:true,elide:true};
 assert.equal(admit(base),true);
 for (const patch of [{sameInput:false},{supported:false},{baseline:false},{phase:false},{proof:'timeout'},{proof:'refuted'}])
   assert.equal(admit({...base,...patch}),false);
 assert.equal(admit({...base,required:false,elide:false,proof:'unknown'}),true);
});
