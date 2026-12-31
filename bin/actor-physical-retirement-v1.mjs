// Abstract host retirement model: two owners, at most two leases per owner.
// No claim of actual native arena release or compiler refinement.
import assert from 'node:assert/strict';
const initial={closed:false,owners:[true,true],leases:[0,0],running:-1};
const events=['fault','close','end','begin0','begin1','retain0','retain1','release0','release1'];
function ready(s){return s.closed&&s.running===-1&&s.leases.every(n=>n===0)&&s.owners.every(p=>!p);}
function step(s,event){
 const n={...s,owners:[...s.owners],leases:[...s.leases]};
 const i=Number(event.at(-1));
 if(event==='fault'||(event==='close'&&s.running===-1&&s.leases.every(v=>v===0)))n.closed=true;
 else if(event==='end'&&s.running!==-1)n.running=-1;
 else if(event.startsWith('release')&&s.leases[i]>0)n.leases[i]--;
 else if(!s.closed&&s.owners[i]){
   if(event.startsWith('begin')&&s.running===-1)n.running=i;
   if(event.startsWith('retain')&&s.leases[i]<2)n.leases[i]++;
 }
 if(n.closed)for(let j=0;j<2;j++)if(n.running!==j&&n.leases[j]===0)n.owners[j]=false;
 return n;
}
function check(s,event,n){
 for(let i=0;i<2;i++){
   assert(n.leases[i]>=0&&n.leases[i]<=2);
   if(n.running===i||n.leases[i]>0)assert(n.owners[i]);
   if(!n.owners[i])assert(n.running!==i&&n.leases[i]===0);
   if(s.closed){assert(n.closed);assert(n.leases[i]<=s.leases[i]);assert(!n.owners[i]||s.owners[i]);}
   if(n.closed&&n.running!==i&&n.leases[i]===0)assert(!n.owners[i]);
 }
 if(s.closed&&event.startsWith('begin'))assert.deepEqual(n,s);
 if(s.closed&&event.startsWith('retain'))assert.deepEqual(n,s);
 if(ready(n))assert(n.closed&&n.running===-1&&n.leases.every(v=>v===0));
 if(ready(s))assert.deepEqual(n,s);
}
const seen=new Set(),queue=[initial];let transitions=0;
while(queue.length){
 const s=queue.shift(),key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
 for(const event of events){const n=step(s,event);check(s,event,n);transitions++;if(!seen.has(JSON.stringify(n)))queue.push(n);}
}
const trace=events=>events.reduce((s,event)=>{const n=step(s,event);check(s,event,n);return n;},initial);
assert.deepEqual(trace(['retain0','retain0','retain1','fault','release0']).owners,[true,true]);
assert.deepEqual(trace(['retain0','retain1','fault','release0']).owners,[false,true]);
assert.deepEqual(trace(['begin0','fault']).owners,[true,false]);
assert(ready(trace(['begin0','retain0','fault','end','release0'])));
assert(!ready(trace(['retain0','close'])));
const pinned=trace(['retain0','fault']),running=trace(['begin0','fault']);
for(const [s,event,n] of [
 [pinned,'fault',{...pinned,owners:[false,false]}],
 [running,'fault',{...running,owners:[false,false]}],
 [pinned,'retain1',{...pinned,owners:[true,true],leases:[1,1]}]
])assert.throws(()=>check(s,event,n));
console.log(JSON.stringify({subject:'reference_model',states:seen.size,transitions,trace_controls:5,mutation_controls:3,backend_execution:'NOT_EXECUTED'}));
