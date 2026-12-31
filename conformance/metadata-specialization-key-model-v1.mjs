import assert from 'node:assert/strict';
// Finite model of pure, checked static metadata. Not a compiler ABI or cache proof.
// Distinct callable identities/receivers are not part of reusable code identity.
const values=[['i64','0'],['i64','1'],['string','0'],['string','1'],['string','x|y'],['string',''],['bool',false],['bool',true]];
const contexts=[];
for(const decl of ['d0','d1'])for(const generic of ['g0','g1'])for(const profile of ['p0','p1'])
  for(const a of values)for(const b of values)contexts.push({decl,generic,profile,slots:[a,b]});
const key=c=>JSON.stringify([c.decl,c.generic,c.profile,c.slots]);
const equal=(a,b)=>a.decl===b.decl&&a.generic===b.generic&&a.profile===b.profile&&a.slots.every((v,i)=>v[0]===b.slots[i][0]&&v[1]===b.slots[i][1]);
let pairs=0;
for(const a of contexts)for(const b of contexts){assert.equal(key(a)===key(b),equal(a,b));pairs++;}
let orderChecks=0;
for(const c of contexts)for(const order of [[0,1],[1,0]]){
  const source=order.map(i=>[i,c.slots[i]]);
  const canonical=Array(2);for(const [i,v] of source)canonical[i]=v;
  assert.equal(key({...c,slots:canonical}),key(c));orderChecks++;
}
// Sensitivity: fields cannot be omitted and typed values cannot be stringified without tags.
const mutants=[c=>JSON.stringify([c.generic,c.profile,c.slots]),c=>JSON.stringify([c.decl,c.profile,c.slots]),c=>JSON.stringify([c.decl,c.generic,c.slots]),c=>JSON.stringify([c.decl,c.generic,c.profile,c.slots.map(v=>String(v[1]))]),c=>JSON.stringify([c.decl,c.generic,c.profile,[...c.slots].sort()])];
for(const mutant of mutants){const seen=new Map();let found=false;for(const c of contexts){const k=mutant(c);if(seen.has(k)&&!equal(c,seen.get(k))){found=true;break;}seen.set(k,c);}assert(found);}
// Bounded cache: at most two code keys, two live alias slots. Code reuse must
// preserve separate alias IDs and receiver; reject capacity without mutation.
const domain=[contexts[0],contexts[1],contexts[64]];
const start={cache:[],aliases:[null,null],next:0};
const actions=[];
for(let slot=0;slot<2;slot++){
  for(let ctx=0;ctx<domain.length;ctx++)for(let receiver=0;receiver<2;receiver++)actions.push(['bind',slot,ctx,receiver]);
  actions.push(['drop',slot,0,0],['call',slot,0,0]);
}
function machine(s,[op,slot,ctx,receiver],mut=''){
  const t=structuredClone(s), old=t.aliases[slot];
  if(op==='drop'){if(!old)return [s,'deny'];t.aliases[slot]=null;return [t,'ok'];}
  if(op==='call')return [s,old?{id:old.id,receiver:old.receiver,context:old.ctx}:'deny'];
  if(old||s.next>=4)return [s,'deny'];
  const k=key(domain[ctx]);let code=t.cache.indexOf(k);
  if(code<0){if(t.cache.length===2){if(mut==='publish-denied')t.next++;return [mut==='publish-denied'?t:s,'deny'];}code=t.cache.length;t.cache.push(k);}
  const id=mut==='coalesce-identity'?code:t.next;
  t.aliases[slot]={id,code,ctx,receiver:mut==='erase-receiver'?0:receiver};t.next++;
  return [t,'ok'];
}
function oracle(s,[op,slot,ctx,receiver]){
  const old=s.aliases[slot];
  if(op==='call')return [s,old===null?'deny':{id:old.id,receiver:old.receiver,context:old.ctx}];
  if(op==='drop')return old===null?[s,'deny']:[{...s,aliases:s.aliases.map((v,i)=>i===slot?null:v)},'ok'];
  const code=s.cache.findIndex(k=>k===key(domain[ctx]));
  if(old!==null||s.next===4||(code<0&&s.cache.length===2))return [s,'deny'];
  const index=code<0?s.cache.length:code;
  return [{cache:code<0?[...s.cache,key(domain[ctx])]:s.cache,aliases:s.aliases.map((v,i)=>i===slot?{id:s.next,code:index,ctx,receiver}:v),next:s.next+1},'ok'];
}
const serial=s=>JSON.stringify(s), queue=[start], visited=new Set([serial(start)]), caught=new Set();let transitions=0;
for(let q=0;q<queue.length;q++){
  const s=queue[q],live=s.aliases.filter(Boolean);
  assert.equal(new Set(live.map(a=>a.id)).size,live.length);
  for(const a of live)assert.equal(s.cache[a.code],key(domain[a.ctx]));
  for(const act of actions){const a=machine(s,act),b=oracle(s,act);assert.deepEqual(a,b);transitions++;
    for(const m of ['coalesce-identity','erase-receiver','publish-denied'])if(!caught.has(m)&&serial(machine(s,act,m))!==serial(b))caught.add(m);
    const k=serial(a[0]);if(!visited.has(k)){visited.add(k);queue.push(a[0]);}
  }
}
assert.equal(caught.size,3);
console.log(JSON.stringify({contexts:contexts.length,pairs,orderChecks,states:queue.length,transitions,mutantsRejected:mutants.length+caught.size}));
