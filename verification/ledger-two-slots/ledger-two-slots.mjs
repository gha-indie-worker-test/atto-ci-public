import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {createMultiPoolReservationLedger: make}=await import(pathToFileURL(process.argv[2]).href);
const V=[0n,1n,2n,1n<<63n,(1n<<64n)-1n];
const zero=[0n,0n];
const request=(a,b,m)=>[m&1?a:null,m&2?b:null];
const charge=r=>r.map(x=>x??0n);
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const fits=(u,d,c,m)=>m!==0&&add(u,d).every((x,i)=>x<=c[i]);
let histories=0,secondAccepted=0,both=0;
for(const c0 of V)for(const c1 of V)for(const a0 of V)for(const a1 of V)
for(const b0 of V)for(const b1 of V)for(let m=0;m<4;m++)for(let n=0;n<4;n++){
 const cap=[c0,c1],l=make(cap,2),ar=request(a0,a1,m),br=request(b0,b1,n),x=charge(ar),y=charge(br);
 const ok1=fits(zero,x,cap,m),t=l.reserve(ar);assert.equal(t!==null,ok1);
 const u=ok1?x:zero;assert.deepEqual(l.snapshot(),u);
 const ok2=fits(u,y,cap,n),v=l.reserve(br);assert.equal(v!==null,ok2);
 const w=ok2?add(u,y):u;assert.deepEqual(l.snapshot(),w);
 if(ok2)secondAccepted++;
 if(ok1&&ok2){both++;assert.notEqual(t,v);assert.equal(l.reserve(zero),null);assert.deepEqual(l.snapshot(),w);}
 if((histories&1)===0){
  if(t){assert(l.acknowledgeReclaim(t));assert(!l.acknowledgeReclaim(t));assert.deepEqual(l.snapshot(),ok2?y:zero);}
  if(v)assert(l.acknowledgeReclaim(v));
 }else{
  if(v){assert(l.acknowledgeReclaim(v));assert(!l.acknowledgeReclaim(v));assert.deepEqual(l.snapshot(),u);}
  if(t)assert(l.acknowledgeReclaim(t));
 }
 assert.deepEqual(l.snapshot(),zero);const z=l.reserve(zero);assert(z);assert.notEqual(z,t);assert.notEqual(z,v);
 assert(!l.acknowledgeReclaim(t));assert(!l.acknowledgeReclaim(v));assert(l.acknowledgeReclaim(z));assert.deepEqual(l.snapshot(),zero);histories++;
}
assert.deepEqual([histories,secondAccepted,both],[250000,86569,33594]);
console.log(`LEDGER_TWO_SLOTS_PASS histories=${histories} second_accepted=${secondAccepted} both=${both}`);
