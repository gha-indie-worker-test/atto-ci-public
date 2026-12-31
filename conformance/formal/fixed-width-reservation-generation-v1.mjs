import assert from 'node:assert/strict';
let total=0, refunds=0, retirements=0;
for(let g=1;g<=255;g++)for(let q=0;q<=255;q++)for(const live of [false,true]){
 if(g===255&&live)continue;
 const refund=live&&g===q;
 const next=refund?(g+1)&255:g;
 const nextLive=live&&!refund;
 assert(next>0);
 if(refund){assert(next>g&&!nextLive&&next!==q);refunds++;if(next===255)retirements++}
 else assert(next===g&&nextLive===live);
 assert(!(next===255&&nextLive));
 total++;
}
assert.deepEqual([total,refunds,retirements],[130304,254,1]);
console.log('FIXED_GENERATION_PASS cases='+total+' refunds='+refunds+' retirements='+retirements);
