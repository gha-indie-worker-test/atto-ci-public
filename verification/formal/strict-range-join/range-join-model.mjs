// Independent finite-domain audit of the abstract interval join contract.
// Not a test of the C# parser or emitted native code.
import assert from 'node:assert/strict';
const domain=[-3,-2,-1,0,1,2,3],ranges=[];
function has(r,x){return r.lo<=x&&x<=r.hi&&!(x===0&&r.z)&&!(x===-1&&r.m)}
for(const lo of domain)for(const hi of domain)if(lo<=hi)for(const z of [false,true])for(const m of [false,true]){
 const r={lo,hi,z,m},values=domain.filter(x=>has(r,x));if(values.length)ranges.push({lo:values[0],hi:values.at(-1),z,m,values});
}
let pairs=0,checks=0,continuations=0,zeroMutants=0,minusOneMutants=0;
for(const a of ranges)for(const b of ranges){
 const joined={lo:Math.min(a.lo,b.lo),hi:Math.max(a.hi,b.hi),z:!has(a,0)&&!has(b,0),m:!has(a,-1)&&!has(b,-1)};
 const exact=new Set([...a.values,...b.values]);pairs++;
 for(const x of domain){if(exact.has(x))assert.ok(has(joined,x));checks++;}
 assert.equal(has(joined,0),exact.has(0));assert.equal(has(joined,-1),exact.has(-1));checks+=2;
 for(const ra of [false,true])for(const rb of [false,true]){
  if(ra&&rb)continue;
  const live=ra?b:rb?a:joined;
  for(const x of domain){if((!ra&&a.values.includes(x))||(!rb&&b.values.includes(x)))assert.ok(has(live,x));continuations++;}
 }
 if(exact.has(0)&&(!has(a,0)||!has(b,0)))zeroMutants++;
 if(exact.has(-1)&&(!has(a,-1)||!has(b,-1)))minusOneMutants++;
}
assert.ok(zeroMutants&&minusOneMutants);
console.log(JSON.stringify({ranges:ranges.length,pairs,checks,continuations,zeroMutants,minusOneMutants}));
