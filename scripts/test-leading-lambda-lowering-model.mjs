// Exhaustive small-domain differential of independent mathematical checked
// operations vs widened two's-complement rules. Not production compiler execution.
import assert from 'node:assert/strict';
const MIN=-128,MAX=127;
// Signed Atto integers have no negative zero; JS Number does.
const ref=(n)=>n<MIN||n>MAX?null:n===0?0:n;
const narrow=(n)=>((n+128)&255)-128;
const sign=(n)=>n<0;
let pairs=0,operations=0,negations=0,mutants={wrapAdd:0,wrapSub:0,wrapMul:0,negMin:0};
for(let a=MIN;a<=MAX;a++){
  const expected=ref(-a), actual=a===MIN?null:narrow(-a);
  assert.equal(actual,expected);
  if(narrow(-a)!==expected)mutants.negMin++;
  negations++;
  for(let b=MIN;b<=MAX;b++){
    const add=narrow(a+b), sub=narrow(a-b), prod=a*b;
    const gotAdd=sign(a)===sign(b)&&sign(a)!==sign(add)?null:add;
    const gotSub=sign(a)!==sign(b)&&sign(a)!==sign(sub)?null:sub;
    const low=narrow(prod);
    // Compare signed-extended low byte to signed wide product.
    const gotMul=low===prod?low:null;
    assert.equal(gotAdd,ref(a+b));assert.equal(gotSub,ref(a-b));assert.equal(gotMul,ref(prod));
    if(add!==ref(a+b))mutants.wrapAdd++;
    if(sub!==ref(a-b))mutants.wrapSub++;
    if(low!==ref(prod))mutants.wrapMul++;
    pairs++;operations+=3;
  }
}
let layouts=0,lookups=0,collisionMutant=0,shadowMutant=0;
for(let p=0;p<=8;p++)for(let c=0;c<=8-p;c++){
  layouts++;
  const formals=Array.from({length:p},(_,i)=>100+i), captures=Array.from({length:c},(_,i)=>200+i);
  const frame=[...formals,...captures];
  for(let i=0;i<p;i++)for(let j=0;j<c;j++)for(const shadow of [false,true]){
    const reference=shadow?formals[i]:captures[j];
    assert.equal(frame[shadow?i:p+j],reference);
    if(frame[j]!==captures[j])collisionMutant++;
    if(shadow&&frame[p+j]!==reference)shadowMutant++;
    lookups++;
  }
}
let ordered=0,dropped=0,swapped=0;
const states=[{tag:0,value:42},{tag:1},{tag:2}];
const first=(a,b)=>a.tag?a:b;
for(const a of states)for(const b of states)for(const c of states){
  const ref=[a,b,c].find(r=>r.tag)||c;
  assert.deepEqual(first(first(a,b),c),ref);
  if(first(b,c)!==ref)dropped++;
  if(first(b,first(a,c))!==ref)swapped++;
  ordered++;
}
assert.equal(pairs,65536);assert.equal(operations,196608);assert.equal(negations,256);
assert.equal(layouts,45);assert.equal(ordered,27);
for(const n of [...Object.values(mutants),collisionMutant,shadowMutant,dropped,swapped])assert.ok(n>0);
console.log(JSON.stringify({pairs,operations,negations,layouts,lookups,ordered,mutants:{...mutants,collisionMutant,shadowMutant,dropped,swapped},compilerExecution:false}));
