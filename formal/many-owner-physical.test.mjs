import assert from 'node:assert/strict';
import fs from 'node:fs';
// Replay any observed ordering within this phase-controlled workload.
function verify(rows,n,a,b){
 const owners=Array.from({length:n},()=>({state:'new',live:[0,0],next:0,failed:false,replayed:false}));
 let used=[0,0],grants=0,allocs=0,frees=0,failures=0,replays=0,reserves=0;
 for(const [tag,id,p,v,u0,u1] of rows){
  assert(id>=0&&id<n);const o=owners[id];
  if(tag==='R'){
   assert.equal(o.state,'new');assert.equal(p,0);const ok=used[0]+8<=8*a&&used[1]+16<=16*b&&used[0]/8<16;assert.equal(v,Number(ok));reserves++;
   o.state=ok?'active':'denied';if(ok){used[0]+=8;used[1]+=16;grants++;}
  }else if(tag==='A'||tag==='X'){
   assert.equal(reserves,n);assert.equal(o.state,'active');assert(!o.failed);assert.equal(p,o.next);assert(p<2);assert.equal(v,[8,16][p]);assert.equal(tag,id%3===p+1?'X':'A');
   if(tag==='A'){o.live[p]=v;o.next++;allocs++;}else{o.failed=true;failures++;}
  }else if(tag==='F'){
   assert.equal(o.state,'active');assert(o.failed||o.next===2);assert(p<2&&p>=0);assert.equal(o.live[p],v);assert(v>0);o.live[p]=0;frees++;
  }else if(tag==='S'){
   assert.equal(o.state,'active');assert(o.failed||o.next===2);assert.deepEqual(o.live,[0,0]);assert.equal(p,0);assert.equal(v,0);used[0]-=8;used[1]-=16;o.state='settled';
  }else if(tag==='N'){assert.equal(o.state,'settled');assert(!o.replayed);assert.equal(p,0);assert.equal(v,0);o.replayed=true;replays++;}else assert.fail('unknown event');
  assert.deepEqual([u0,u1],used);assert(used[0]>=0&&used[1]>=0&&used[0]<=8*a&&used[1]<=16*b);
  for(let j=0;j<2;j++)assert(owners.reduce((s,x)=>s+x.live[j],0)<=used[j]);
 }
 assert.equal(reserves,n);assert.equal(grants,Math.min(n,a,b,16));assert.equal(allocs,frees);assert.equal(replays,grants);assert.deepEqual(used,[0,0]);assert(owners.every(o=>o.state==='denied'||o.state==='settled'&&o.replayed));return {grants,allocs,frees,failures,replays};
}
const num=x=>{assert(/^(0|[1-9][0-9]*)$/.test(x));const v=Number(x);assert(Number.isSafeInteger(v));return v;};
let rows=null,key,cases=0,attempts=0,negative=0,tot={grants:0,allocs:0,frees:0,failures:0,replays:0};
for(const line of fs.readFileSync(process.argv[2],'utf8').trimEnd().split('\n')){
 const [tag,...rest]=line.split(' '),v=rest.map(num);
 if(tag==='C'){assert.equal(rows,null);assert.deepEqual(v,[[4,8,16,32][Math.floor(cases/16)],[0,1,8,32][Math.floor(cases/4)%4],[0,1,8,32][cases%4]]);key=v;rows=[];}
 else if(tag==='D'){assert(rows);assert.equal(v.length,0);const r=verify(rows,...key);for(const k of Object.keys(tot))tot[k]+=r[k];cases++;attempts+=key[0];
  for(const mut of [x=>x.splice(0,1),x=>x.splice(0,0,[...x[0]]),x=>x[0][4]++,x=>x[0][1]=key[0],x=>x[0][3]^=1,x=>x[0][0]='F']){const bad=structuredClone(rows);mut(bad);assert.throws(()=>verify(bad,...key));negative++;}rows=null;
 }else{assert(rows);assert.equal(v.length,5);rows.push([tag,...v]);}
}
assert.equal(rows,null);assert.equal(cases,64);assert.equal(attempts,960);assert.equal(tot.grants,148);assert.equal(negative,384);console.log(JSON.stringify({cases,attempts,...tot,negative}));
