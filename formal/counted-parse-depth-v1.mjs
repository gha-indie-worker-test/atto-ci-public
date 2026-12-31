// Exact finite-state closure for the abstract scalar grouping guard.
// A leaf consumes one level. Parentheses consume another level until unwind.
// This models the guard, not the concrete recursive parser stack.
import assert from 'node:assert/strict';
function explore(mutant='none'){
 const q=[{outer:0,depth:0,active:false}],seen=new Set(),key=s=>JSON.stringify(s);
 let edges=0,accepted64=false,restored=false,denied=false;
 for(let i=0;i<q.length;i++){
  const s=q[i];if(seen.has(key(s)))continue;seen.add(key(s));
  const next=[];
  if(!s.active){
   for(const outer of [0,1,32,64,127])next.push(['enter',{outer,depth:0,active:true}]);
  }else{
   const limit=Math.min(64,128-s.outer);
   if(s.depth>=1&&s.depth===64)accepted64=true;
   const cap=mutant==='off-by-one'?limit+1:limit;
   if(s.depth<cap)next.push(['push',{...s,depth:s.depth+1}]);
   else denied=true;
   if(s.depth>0)next.push(['pop',{...s,depth:s.depth-1}]);
   next.push(['exit',{outer:mutant==='leak-scope'?s.outer:0,depth:0,active:false}]);
  }
  for(const [event,t] of next){
   edges++;
   if(t.active&&(t.depth>64||t.outer+t.depth>128))return {violation:'off-by-one'};
   if(!t.active&&(t.depth!==0||t.outer!==0))return {violation:'leak-scope'};
   if(event==='exit'&&s.depth>0)restored=true;
   if(!seen.has(key(t)))q.push(t);
  }
 }
 assert.ok(accepted64&&restored&&denied);
 return {states:seen.size,edges};
}
const base=explore();assert.equal(base.violation,undefined);
console.log('COUNTED_PARSE_DEPTH_MODEL_PASS',JSON.stringify(base));
for(const m of ['off-by-one','leak-scope']){
 const r=explore(m);assert.equal(r.violation,m);console.log('COUNTED_PARSE_DEPTH_MUTANT_REJECTED',m);
}
