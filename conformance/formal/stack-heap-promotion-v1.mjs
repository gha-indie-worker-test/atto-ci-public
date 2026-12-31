import assert from 'node:assert/strict';
let total = 0, admitted = 0, denied = 0;
for (let sc=0; sc<=4; sc++) for (let hc=0; hc<=4; hc++) for (let mc=0; mc<=8; mc++)
for (let s=0; s<=sc; s++) for (let h=0; h<=hc; h++) {
  if (s+h>mc) continue;
  for (let c=0; c<=s; c++) for (let b=-1; b<=5; b++)
  for (const a of [false,true]) for (const f of [false,true]) for (const k of [false,true]) {
    const admit = a && f && k && b>0 && b<=s-c && h+b<=hc;
    const ns=s-b, nh=h+b;
    const oracle=a && f && k && b>0 && c<=ns && ns<=sc && 0<=nh && nh<=hc && ns+nh<=mc;
    assert.equal(admit, oracle);
    const s1=admit?ns:s, h1=admit?nh:h;
    assert(c<=s1 && s1<=sc && 0<=h1 && h1<=hc && s1+h1===s+h);
    assert(admit || (s1===s && h1===h));
    total++; if(admit) admitted++; else denied++;
  }
}
assert.deepEqual([total,admitted,denied],[166600,1487,165113]);
console.log(`PROMOTION_MODEL_PASS total=${total} admitted=${admitted} denied=${denied}`);
