// MODEL_ONLY: finite serialized slot/byte reservation refinement, not C++/Java execution.
import assert from 'node:assert/strict';
const ceiling=3, budget=2;
const live=s=>s!=='dead';
const init=cap=>({slots:Array.from({length:cap},()=>null),free:Array.from({length:cap},(_,i)=>cap-1-i),issued:[],used:0,parent:true,closed:false,retired:false,oracle:[]});
const clone=s=>structuredClone(s);
const stageFor={commit:['alloc','io'],rollback:['alloc','dead'],cancel:['io','cancel'],complete:['io','callback'],dispatch:['callback','handler'],finish:['handler','dead']};
function spec(s,op,id,foreign,extent,cap){
 const rec=s.oracle[id-1];
 if(op==='close'){s.closed=true;return 'ok';}
 if(op==='end_parent'){s.parent=false;return 'ok';}
 if(op==='retire'){if(!s.closed||s.parent||s.oracle.some(r=>live(r.stage)))return 'busy';s.retired=true;return 'ok';}
 if(op==='reserve'){
  if(!s.parent||s.retired)return 'parent';
  const active=s.oracle.filter(r=>live(r.stage));
  if(active.length===cap)return 'full';
  if(active.reduce((n,r)=>n+r.extent,0)+extent>budget)return 'bytes';
  if(s.oracle.length===ceiling)return 'exhausted';
  s.oracle.push({stage:'alloc',extent});return 'ticket:'+s.oracle.length;
 }
 if(!rec||foreign||!live(rec.stage))return 'identity';
 if(op==='cancel'&&rec.stage==='cancel')return 'repeat';
 const [from,to]=stageFor[op];
 if(rec.stage!==from&&!(op==='complete'&&rec.stage==='cancel'))return 'identity';
 rec.stage=to;return 'ok';
}
function candidate(s,op,id,foreign,extent,cap,mut){
 if(op==='close'){s.closed=true;return 'ok';}
 if(op==='end_parent'){s.parent=false;return 'ok';}
 if(op==='retire'){
  const busy=mut==='early_retire'?s.slots.some(r=>r&&r.stage!=='alloc'):s.free.length!==cap;
  if(!s.closed||s.parent||busy)return 'busy';s.retired=true;return 'ok';
 }
 if(op==='reserve'){
  if(!s.parent||s.retired)return 'parent';if(!s.free.length)return 'full';
  if(extent>budget-s.used)return 'bytes';if(s.issued.length===ceiling)return 'exhausted';
  const index=s.free.pop(),serial=s.issued.length+1;s.issued.push(index);
  s.slots[index]={serial,stage:'alloc',extent};if(mut!=='uncharged')s.used+=extent;
  return 'ticket:'+serial;
 }
 const index=s.issued[id-1],r=s.slots[index];
 if(!r||foreign||(mut!=='stale'&&r.serial!==id))return 'identity';
 if(op==='cancel'&&r.stage==='cancel')return 'repeat';
 const [from,to]=stageFor[op];
 if(r.stage!==from&&!(op==='complete'&&r.stage==='cancel')&&!(mut==='late_rollback'&&op==='rollback'&&r.stage==='io'))return 'identity';
 if(to==='dead'){s.used-=r.extent;s.slots[index]=null;s.free.push(index);if(mut==='double_free')s.free.push(index);}
 else r.stage=to;
 return 'ok';
}
function invariant(s,cap){
 assert.equal(s.used,s.oracle.filter(r=>live(r.stage)).reduce((n,r)=>n+r.extent,0));assert(s.used>=0&&s.used<=budget);
 assert.equal(s.issued.length,s.oracle.length);assert.equal(new Set(s.free).size,s.free.length);
 assert(s.free.every(i=>Number.isInteger(i)&&i>=0&&i<cap));
 for(let i=0;i<cap;i++){
  const r=s.slots[i];assert.equal(s.free.includes(i),r===null);
  if(r){assert.equal(s.issued[r.serial-1],i);assert.deepEqual({stage:r.stage,extent:r.extent},s.oracle[r.serial-1]);}
 }
 for(let i=0;i<s.oracle.length;i++)if(live(s.oracle[i].stage)){const r=s.slots[s.issued[i]];assert.equal(r.serial,i+1);assert.equal(r.stage,s.oracle[i].stage);}
 if(s.retired)assert(s.closed&&!s.parent&&s.free.length===cap&&s.used===0);
}
function explore(cap,mut=null){
 const first=init(cap),states=[first],seen=new Set([JSON.stringify(first)]);let transitions=0;
 for(let j=0;j<states.length;j++){
  const s=states[j],ops=[['close'],['end_parent'],['retire'],...Array.from({length:budget+1},(_,n)=>['reserve',0,false,n])];
  for(let id=1;id<=Math.max(1,s.issued.length);id++)for(const op of Object.keys(stageFor))for(const foreign of [false,true])ops.push([op,id,foreign]);
  for(const [op,id,foreign,extent] of ops){
   transitions++;const a=clone(s),b=clone(s);
   try{assert.equal(candidate(a,op,id,foreign,extent,cap,mut),spec(b,op,id,foreign,extent,cap));assert.equal(a.closed,b.closed);assert.equal(a.parent,b.parent);assert.equal(a.retired,b.retired);a.oracle=b.oracle;invariant(a,cap);}
   catch(e){return {states:states.length,transitions,witness:{op,id,foreign,extent,reason:e.message}};}
   const key=JSON.stringify(a);if(!seen.has(key)){seen.add(key);states.push(a);}
  }
 }
 return {states:states.length,transitions,witness:null};
}
const rows=[1,2].map(cap=>({cap,...explore(cap)}));for(const r of rows)assert.equal(r.witness,null);
const mutations=['uncharged','stale','late_rollback','double_free','early_retire'].map(m=>{for(const cap of [1,2]){const r=explore(cap,m);if(r.witness)return {mutation:m,cap,...r.witness};}throw new Error('undetected mutant '+m);});
console.log(JSON.stringify({modelOnly:true,ceiling,budget,states:rows.reduce((n,r)=>n+r.states,0),transitions:rows.reduce((n,r)=>n+r.transitions,0),capacities:rows,mutations}));
