import assert from 'node:assert/strict';
import {Authority} from './authority.mjs';import {Oracle} from './oracle.mjs';
const ops=[];for(let i=0;i<3;i++){ops.push(['create',i],['drop',i]);for(let j=0;j<3;j++)for(const d of [false,true])ops.push(['copy',i,j,d]);for(let s=0;s<2;s++)for(const v of [0,2])ops.push(['detach',i,s,v],['write',i,s,v]);}
function invoke(x,[op,i,...args]){return op==='create'?x.create(i):x[op](x.token(i),...args);}
function key(x){return JSON.stringify(x.inspect());}
let comparisons=0,rejected=0,states=0;const seen=new Set(),queue=[[new Authority(),new Oracle(),0]];
seen.add(key(queue[0][0]));for(let k=0;k<queue.length;k++){
 const [a,b,depth]=queue[k];states++;if(depth===5)continue;
 for(const op of ops){const x=a.clone(),y=b.clone();const before=key(x),actual=invoke(x,op),expected=invoke(y,op);assert.equal(actual,expected,JSON.stringify(op));assert.equal(key(x),key(y),JSON.stringify(op));comparisons++;
  if(!actual){assert.equal(key(x),before);rejected++;}
  const sig=key(x);if(!seen.has(sig)){seen.add(sig);queue.push([x,y,depth+1]);}
 }
}
let targeted=0;function check(ok){assert.ok(ok);targeted++;}
for(const C of [Authority,Oracle]){
 const x=new C(7);check(x.create(0));const a=x.token(0);check(x.copy(a,1,false));const b=x.token(1);check(!x.write(a,0,2));check(x.copy(b,2,false));const c=x.token(2);check(x.detach(b,0,3));check(x.write(b,0,4));check(!x.write(c,0,2));check(x.drop(a));check(x.write(c,0,2));check(!x.write(c,1,2));check(x.drop(b));check(x.write(c,1,4));check(x.create(0));check(!x.drop(a));check(!x.write(a,0,3));check(!x.detach(a,0,3));check(!x.copy(a,1,false));check(x.copy(c,1,true));check(x.write(x.token(1),0,9));check(x.inspect().roots[2][0][1]===2);const snap=key(x);check(!x.detach(c,0,10));check(key(x)===snap);
}
console.log(JSON.stringify({states,comparisons,rejected,targeted,depth:5,operations:ops.length}));
