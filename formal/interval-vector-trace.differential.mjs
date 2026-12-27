import assert from 'node:assert/strict';
import {check} from './interval-vector-trace.mjs';
// Independent exhaustive admission permutations. All physical work follows
// the admission prefix; this does not cover settlement/admission overlap.
function* permutations(xs){if(!xs.length){yield [];return;}for(const x of xs)for(const tail of permutations(xs.filter(y=>y!==x)))yield [x,...tail];}
function* schedules(n,prefix=[],inv=0,ret=0){
 if(prefix.length===2*n){yield prefix;return;}
 for(let i=0;i<n;i++){
  const bit=1<<i;
  if(!(inv&bit))yield* schedules(n,[...prefix,[i,'I']],inv|bit,ret);
  else if(!(ret&bit))yield* schedules(n,[...prefix,[i,'R']],inv,ret|bit);
 }
}
const charges=[[4,16],[8,8],[4,16]];
function oracle(schedule,n,a,b,mask){
 const order=[...Array(n).keys()];
 const before=order.flatMap(i=>order.filter(j=>i!==j&&schedule.findIndex(e=>e[0]===i&&e[1]==='R')<schedule.findIndex(e=>e[0]===j&&e[1]==='I')).map(j=>[i,j]));
 for(const candidate of permutations(order)){
  if(before.some(([i,j])=>candidate.indexOf(i)>candidate.indexOf(j)))continue;
  let free=[8*a,16*b],slots=2,valid=true;
  for(const id of candidate){const [x,y]=charges[id];const fits=slots>0&&x<=free[0]&&y<=free[1];if(fits!==Boolean(mask&(1<<id))){valid=false;break;}if(fits){free[0]-=x;free[1]-=y;slots--;}}
  if(valid)return true;
 }
 return false;
}
let cases=0,legal=0,illegal=0;
for(const n of [2,3])for(const schedule of schedules(n))for(const a of [0,1,2,4])for(const b of [0,1,2,4])for(let mask=0;mask<(1<<n);mask++){
 const expected=oracle(schedule,n,a,b,mask);const round=0;const rows=[];const emit=(id,k,p=0,v=0)=>rows.push([rows.length+1,id,k,p,v]);
 for(const [id,k] of schedule){if(k==='I')emit(id,k,...charges[id]);else emit(id,k,0,Number(Boolean(mask&(1<<id))));}
 for(let id=0;id<n;id++)if(mask&(1<<id)){
  const acquired=[];for(let p=0;p<2;p++){if(id%3===p+1){emit(id,'X',p,charges[id][p]);break;}emit(id,'A',p,charges[id][p]);acquired.push(p);}
  for(const p of acquired)emit(id,'F',p,charges[id][p]);emit(id,'S');emit(id,'T',0,1);emit(id,'S');emit(id,'T',0,0);
 }
 const actual=check(rows,n,a,b,round).status;assert.equal(actual,expected?'LINEARIZABLE':'NOT_LINEARIZABLE',JSON.stringify({n,schedule,a,b,mask}));cases++;if(expected)legal++;else illegal++;
}
assert.equal(cases,11904);console.log(JSON.stringify({cases,legal,illegal}));
