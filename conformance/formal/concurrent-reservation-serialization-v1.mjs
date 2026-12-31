import assert from 'node:assert/strict';
let states=0,orders=0,overAdmissionControls=0;
for(let cap=0;cap<=16;cap++)for(let used=0;used<=cap;used++)
for(let a=1;a<=17;a++)for(let b=1;b<=17;b++){
 const headroom=cap-used;
 for(const [x,y] of [[a,b],[b,a]]){
  let u=used;const one=x<=cap-u;if(one)u+=x;
  const two=y<=cap-u;if(two)u+=y;
  assert(u<=cap&&u>=used);
  assert.equal(u,used+(one?x:0)+(two?y:0));
  assert.equal(one&&two,x+y<=headroom);
  orders++;
 }
 if(a<=headroom&&b<=headroom&&a+b>headroom)overAdmissionControls++;
 states++;
}
console.log(JSON.stringify({states,orders,overAdmissionControls}));
