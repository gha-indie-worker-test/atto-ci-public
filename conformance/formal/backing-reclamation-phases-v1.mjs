import assert from 'node:assert/strict';
let cases=0,accepted=0,denied=0,refunds=0;
for(let cap=0;cap<=12;cap++)for(let other=0;other<=cap;other++)for(let phase=0;phase<=3;phase++)
for(let bytes=0;bytes<=cap-other;bytes++){
 if((phase===0)!==(bytes===0))continue;
 for(let request=0;request<=13;request++)for(let op=0;op<=5;op++){
  let p=phase,b=bytes,ok=false;
  if(op===0&&p===0&&request>0&&request<=cap-other){p=1;b=request;ok=true}
  else if(op===1&&p===1){p=2;ok=true}
  else if((op===2&&p===1)||(op===3&&p===2)){p=3;ok=true}
  else if(op===4&&p===3){p=0;b=0;ok=true;refunds++}
  assert(b+other<=cap&&b>=0&&(p===0)===(b===0));
  if(!ok){assert.equal(p,phase);assert.equal(b,bytes);denied++}else accepted++;
  if(b<bytes)assert(phase===3&&op===4&&ok);
  cases++;
 }
}
console.log(JSON.stringify({cases,accepted,denied,refunds}));
