// Host-only finite transition model; not compiler conformance.
import assert from 'node:assert/strict';
const types=['int','bool','string'];
const keys=['foo','bar','extra'];
const required=new Set(['foo']);
const declared={foo:new Set(['int']),bar:new Set(['bool'])};
const rests=[new Set(),new Set(['string']),new Set(types)];
const all=[undefined,...types];
let states=0, transitions=0, checks=0;
const mutants=new Map();
for(const rest of rests){
 const allowed=(k,v)=>v!==undefined&&(declared[k]??rest).has(v);
 const valid=s=>keys.every(k=>s[k]===undefined?!required.has(k):allowed(k,s[k]));
 const join=new Set([...Object.values(declared).flatMap(s=>[...s]),...rest]);
 const put=(s,k,v)=>allowed(k,v)?{...s,[k]:v}:s;
 const del=(s,k)=>required.has(k)?s:{...s,[k]:undefined};
 const bulk=(s,a,b)=>allowed(...a)&&allowed(...b)?put(put(s,...a),...b):s;
 const record=(name,s,t)=>{if(!valid(t)&&!mutants.has(name))mutants.set(name,{before:s,after:t});};
 for(const foo of all)for(const bar of all)for(const extra of all){
  const s={foo,bar,extra};if(!valid(s))continue;states++;
  const verify=t=>{transitions++;assert(valid(t));};
  for(const k of keys){
   const v=s[k];if(v!==undefined){assert(join.has(v));assert(allowed(k,v));checks+=2;}
   verify(del(s,k));
   record('unguarded-delete',s,{...s,[k]:undefined});
   for(const v of types){
    const t=put(s,k,v);verify(t);
    if(!allowed(k,v)){assert.equal(t,s);checks++;}
    if(join.has(v))record('base-union-only-put',s,{...s,[k]:v});
    if(rest.has(v)||declared[k]?.has(v))record('rest-overrides-known',s,{...s,[k]:v});
    for(const l of keys)for(const w of types){
      const a=[k,v],b=[l,w],t=bulk(s,a,b);verify(t);
      if(!allowed(...a)||!allowed(...b)){assert.equal(t,s);checks++;}
      if(allowed(...a)&&!allowed(...b)&&s[k]!==v)
        if(!mutants.has('non-atomic-bulk')) mutants.set('non-atomic-bulk',{before:s,partial:put(s,...a),invalid:b});
    }
   }
  }
  verify(s); // clear rejected because foo is required
  record('unguarded-clear',s,{});
 }
}
assert.equal(mutants.size,5);
console.log(JSON.stringify({states,transitions,checks,mutants:Object.fromEntries(mutants)},null,2));
