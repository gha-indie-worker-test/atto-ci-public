// Independent exact BigInt product vs quotient-bound preflight and round-trip.
// No production compiler execution or compiler-refinement claim.
import assert from 'node:assert/strict';
let seed=0x4d595df4d0f33173n;const mask=(1n<<64n)-1n;
function next(){seed^=seed<<13n;seed&=mask;seed^=seed>>7n;seed^=seed<<17n;return seed&=mask;}
for(const n of [8,16,32,64]){
 const h=1n<<BigInt(n-1),lo=-h,hi=h-1n,u=2n*h-1n;
 let signed=0,unsigned=0,so=0,uo=0;const mutants={positiveOnly:0,signedAbsMin:0,wrappedAlwaysFits:0,unsignedSignedLimit:0};
 function checkS(a,b){const p=a*b,ok=p>=lo&&p<=hi; const absA=a<0n?-a:a,absB=b<0n?-b:b;const negative=(a<0n)!==(b<0n); const limit=negative?h:hi;const guard=absB===0n||absA<=limit/absB;const widened=BigInt.asIntN(2*n,p);assert.equal(widened,p);assert.equal(BigInt.asIntN(n,widened)===widened,ok);assert.equal(guard,ok);signed++;if(!ok)so++;if((absB===0n||absA<=hi/absB)!==ok)mutants.positiveOnly++;const brokenAbsA=BigInt.asIntN(n,absA),brokenAbsB=BigInt.asIntN(n,absB);if((brokenAbsB===0n||brokenAbsA<=limit/brokenAbsB)!==ok)mutants.signedAbsMin++;if(!ok)mutants.wrappedAlwaysFits++;}
 function checkU(a,b){const p=a*b,ok=p<=u;assert.equal(BigInt.asUintN(2*n,p),p);assert.equal(BigInt.asUintN(n,p)===p,ok);assert.equal(b===0n||a<=u/b,ok);unsigned++;if(!ok)uo++;if((b===0n||a<=hi/b)!==ok)mutants.unsignedSignedLimit++;}
 if(n===8){for(let a=lo;a<=hi;a++)for(let b=lo;b<=hi;b++)checkS(a,b);for(let a=0n;a<=u;a++)for(let b=0n;b<=u;b++)checkU(a,b);}else{const sv=[lo,lo+1n,-(h>>1n),-3n,-2n,-1n,0n,1n,2n,3n,h>>1n,hi-1n,hi],uv=[0n,1n,2n,3n,h-1n,h,h+1n,u-1n,u];for(const a of sv)for(const b of sv)checkS(a,b);for(const a of uv)for(const b of uv)checkU(a,b);for(let i=0;i<8192;i++){checkS(BigInt.asIntN(n,next()),BigInt.asIntN(n,next()));checkU(BigInt.asUintN(n,next()),BigInt.asUintN(n,next()));}}
 for(const [k,v] of Object.entries(mutants))assert.ok(v>0,k);console.log(JSON.stringify({width:n,signed,unsigned,signedOverflows:so,unsignedOverflows:uo,mutants}));
}
