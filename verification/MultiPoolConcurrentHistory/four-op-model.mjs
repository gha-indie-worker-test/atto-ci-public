// Bounded abstract admission/reclaim/snapshot model; not implementation refinement.
import assert from 'node:assert/strict';
const perm = xs => xs.length ? xs.flatMap((x,i)=>perm(xs.filter((_,j)=>j!==i)).map(t=>[x,...t])) : [[]];
const ops=[0,1,2,3], orders=perm(ops);
const schedules=perm([0,1,2,3,4,5,6,7]).flatMap(e=>{
 const pos=Array.from({length:8},(_,k)=>e.indexOf(k));
 if(ops.some(k=>pos[k]>pos[k+4]))return [];
 const legal=orders.filter(o=>o.every((a,i)=>o.slice(i+1).every(b=>pos[b+4]>pos[a])));
 return [{response:e.filter(k=>k>=4).map(k=>k-4),legal}];
});
function trace(order,cap,peer,req,mut=''){
 let u=[...peer];const out=Array(4).fill(null);
 for(const k of order){
  if(k===2){u=u.map((v,i)=>v-peer[i]);out[k]=true;}
  else if(k===3)out[k]=[...u];
  else {const r=req[k];const ok=r[0]<=cap[0]-u[0]&&(mut==='omit_second'||r[1]<=cap[1]-u[1]);out[k]=ok;
   if(ok)u=u.map((v,i)=>v+r[i]);else if(mut==='partial')u[0]+=r[0];}
 }
 return JSON.stringify([out,u]);
}
let configs=0,histories=0,forbidden=0;const controls=new Map();
for(let ca=1;ca<=3;ca++)for(let cb=1;cb<=3;cb++)
for(let pa=0;pa<=ca;pa++)for(let pb=0;pb<=cb;pb++)
for(const req of [[[1,2],[2,1]],[[2,2],[1,1]]]){
 const cap=[ca,cb],peer=[pa,pb];configs++;
 const traces=new Map(orders.map(o=>[o.join(),trace(o,cap,peer,req)]));
 const mutants=['omit_second','partial'].filter(m=>!controls.has(m)).map(m=>[m,new Map(orders.map(o=>[o.join(),trace(o,cap,peer,req,m)]))]);
 for(const {response,legal} of schedules){
  const expected=new Set(legal.map(o=>traces.get(o.join())));
  assert.ok(expected.has(traces.get(response.join())));histories++;
  for(const [m,t] of mutants)if(!controls.has(m)&&!expected.has(t.get(response.join())))controls.set(m,{cap,peer,req,response,outcome:t.get(response.join())});
  if(orders.some(o=>!expected.has(traces.get(o.join()))))forbidden++;
 }
}
assert.deepEqual([configs,schedules.length,histories,controls.size,forbidden],[162,2520,408240,2,270216]);
console.log(`FOUR_OP_HISTORY_PASS configs=${configs} schedules=${schedules.length} histories=${histories} violations=0 controls=${controls.size} forbidden_outcome_histories=${forbidden}`);
for(const [m,w] of controls)console.log(m,JSON.stringify(w));
