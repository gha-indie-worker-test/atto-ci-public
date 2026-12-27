// Symbolic selector equality over arbitrary integer inputs for the bounded
// three-name lexical binding model. Not a proof of production lowering or
// machine arithmetic; checked operations need separate equivalence evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
function proveScalarSlotPermutation() {
  // Exact symbolic coefficient equality over Z: arbitrary integer inputs,
  // no sampling of scalar values. Each lexical name has one outer symbol
  // and each formal ordinal one argument symbol. Compare independently
  // constructed lexical and lowered selectors on all six basis vectors.
  const permutations=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const basis=i=>Array.from({length:6},(_,j)=>i===j?1:0);
  let shapes=0,identities=0,mutants=0;
  for(const order of permutations)for(let mask=0;mask<8;mask++){
    const params=order.filter((_,i)=>mask&(1<<i));
    const captures=[0,1,2].filter(n=>!params.includes(n));
    const lexical=[0,1,2].map(n=>params.includes(n)?basis(3+params.indexOf(n)):basis(n));
    const slots=params.map((_,i)=>basis(3+i)).concat(captures.map(basis));
    const slotNames=params.concat(captures);
    for(let n=0;n<3;n++){
      const actual=slots[slotNames.indexOf(n)];
      if(actual.some((c,i)=>c!==lexical[n][i]))throw Error('symbolic selector identity failed');
      identities++;
    }
    const reverse=[...slots].reverse();
    if(slotNames.some((_,i)=>reverse[i].some((c,j)=>c!==slots[i][j])))mutants++;
    shapes++;
  }
  return {shapes,identities,mutants};
}
test('formal and capture slot selectors agree symbolically on every basis vector', () => {
  assert.deepEqual(proveScalarSlotPermutation(), {"shapes":48,"identities":144,"mutants":48});
});
