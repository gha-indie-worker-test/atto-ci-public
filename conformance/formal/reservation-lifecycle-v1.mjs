import assert from 'node:assert/strict';
let cases=0,admitted=0,denied=0,duplicateRefundDenied=0;
for(let cap=0;cap<=8;cap++)for(let a=0;a<=cap;a++)for(let b=0;b<=cap-a;b++)
for(let ga=1;ga<=3;ga++)for(let gb=1;gb<=3;gb++)
for(const i of [0,1])for(const reserve of [false,true])for(let g=0;g<=4;g++)
for(let bytes=0;bytes<=9;bytes++){
 const charges=[a,b], gens=[ga,gb];
 const expected=g===gens[i]&&(reserve?charges[i]===0&&bytes>0&&bytes<=cap-a-b:charges[i]>0&&bytes===charges[i]);
 const next=charges.slice(), ng=gens.slice();
 if(expected){next[i]=reserve?bytes:0;if(!reserve)ng[i]++;admitted++}else denied++;
 assert(next[0]+next[1]<=cap && next.every(x=>x>=0));
 assert.equal(next[1-i],charges[1-i]);assert.equal(ng[1-i],gens[1-i]);
 if(!expected){assert.deepEqual(next,charges);assert.deepEqual(ng,gens)}
 if(expected&&!reserve){assert.notEqual(g,ng[i]);duplicateRefundDenied++}
 cases++;
}
console.log(JSON.stringify({cases,admitted,denied,duplicateRefundDenied}));
