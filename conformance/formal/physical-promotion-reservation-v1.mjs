import assert from 'node:assert/strict';
let total=0, admitted=0, denied=0, committed=0, rolledBack=0;
for(let m=0;m<=16;m++)for(let p=0;p<=m;p++)for(let t=0;t<=p;t++)
for(let b=1;b<=17;b++)for(const auth of [false,true])for(const copy of [false,true]){
 const ok=auth&&b<=m-p&&b<=p-t;
 const peak=ok?p+b:p;
 const final=ok?peak-b:p;
 const oracle=auth&&p+b<=m&&p-t-b>=0;
 assert.equal(ok,oracle);
 assert(peak<=m&&peak>=p&&final===p);
 if(!ok){assert.equal(peak,p);denied++}else{admitted++;if(copy)committed++;else rolledBack++}
 total++;
}
console.log(JSON.stringify({total,admitted,denied,committed,rolledBack}));
