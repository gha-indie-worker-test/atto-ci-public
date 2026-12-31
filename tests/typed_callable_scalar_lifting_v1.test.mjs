// Exhaustive finite reference for frozen scalar capture lifting.
// No compiler execution, allocation or general closure proof is implied.
import test from 'node:test';
import assert from 'node:assert/strict';
function verifyLiftedScalarBindings() {
  // Finite lexical-snapshot reference: evaluate source by names and lowered
  // representation by slots, with independently computed input bindings.
  const values=[-1,0,2], names=['a','b','c'];
  let cases=0, captureless=0, capturing=0, mutationDetected=0;
  const perms=[['a','b','c'],['a','c','b'],['b','a','c'],['b','c','a'],['c','a','b'],['c','b','a']];
  for(const order of perms) for(let mask=0;mask<8;mask++){
    const formals=order.filter((_,i)=>mask&(1<<i));
    const captures=names.filter(n=>!formals.includes(n));
    for(const a of values)for(const b of values)for(const c of values){
      const initial={a,b,c};
      for(const x of values)for(const y of values)for(const z of values){
        const argumentsByOrdinal=[x,y,z].slice(0,formals.length);
        const lexical={...initial};
        formals.forEach((n,i)=>{lexical[n]=argumentsByOrdinal[i]});
        const expected=lexical.a*100+lexical.b*10+lexical.c;
        const slots=[...formals,...captures];
        const lowered=[...argumentsByOrdinal,...captures.map(n=>initial[n])];
        const evaluate=xs=>xs[slots.indexOf('a')]*100+xs[slots.indexOf('b')]*10+xs[slots.indexOf('c')];
        if(evaluate(lowered)!==expected)throw Error('scalar lifting changed result');
        if(new Set(slots).size!==3)throw Error('duplicate or missing slot');
        // Deliberate wrong-order mutant, not all inputs distinguish it.
        if(evaluate([...lowered].reverse())!==expected)mutationDetected++;
        if(captures.length===0)captureless++;else capturing++;
        cases++;
      }
    }
  }
  if(mutationDetected===0)throw Error('insensitive test oracle');
  return {cases,captureless,capturing,mutationDetected};
}
test('scalar formal order and frozen capture slots preserve lexical results', () => {
  assert.deepEqual(verifyLiftedScalarBindings(), {"cases":34992,"captureless":4374,"capturing":30618,"mutationDetected":23328});
});
