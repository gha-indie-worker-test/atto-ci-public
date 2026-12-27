import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const pairCmp=(a,b)=>cmp(a.caller,b.caller)||cmp(a.callee,b.callee);
const exactKeys=(o,keys)=>{assert(o&&typeof o==='object'&&!Array.isArray(o));assert.deepEqual(Object.keys(o).sort(cmp),keys.sort(cmp));};
const procedure=/^__root__\.[A-Za-z_][A-Za-z0-9_]*\/(0|[1-9][0-9]{0,2})$/;
export function verifyInventory(receipt, source, expected) {
 // expected must come from an independently reviewed source/profile fixture,
 // not from the receipt being checked. Internal consistency alone cannot
 // establish completeness of a compiler-produced inventory.
 assert(Buffer.isBuffer(source)&&source.length<=1048576);
 assert(expected&&['checked-scalar-ir','verified-scalar-cfg'].includes(expected.scope));
 exactKeys(receipt,['version','unit','scope','call_sites_complete','communication_complete','procedures','sites','distinct_call_edges','site_count','distinct_edge_count']);
 assert.equal(receipt.version,'atto-static-call-sites/v1');
 assert.equal(receipt.unit,'sha256:'+createHash('sha256').update(source).digest('hex'));
 assert.equal(receipt.scope,expected.scope);
 assert.equal(receipt.call_sites_complete,true);
 assert.equal(receipt.communication_complete,false);
 assert(Array.isArray(receipt.procedures)&&receipt.procedures.length<=512);
 const ids=new Set(receipt.procedures);
 assert.equal(ids.size,receipt.procedures.length);
 for(const p of ids){assert(typeof p==='string'&&p.length<=256&&procedure.test(p));}
 assert.deepEqual(receipt.procedures,[...ids].sort(cmp));
 assert.deepEqual(receipt.procedures,expected.procedures);
 assert(Array.isArray(receipt.sites)&&receipt.sites.length<=8192);
 const ordinals=new Map(),edges=new Map();
 let previous='';
 for(const s of receipt.sites){
   exactKeys(s,['caller','callee','ordinal','relation','guard']);
   assert(ids.has(s.caller)&&ids.has(s.callee));
   assert(cmp(previous,s.caller)<=0);previous=s.caller;
   assert.equal(s.ordinal,ordinals.get(s.caller)??0);
   ordinals.set(s.caller,s.ordinal+1);
   assert.equal(s.relation,'call');assert.equal(s.guard,'unproved');
   edges.set(JSON.stringify([s.caller,s.callee]),{caller:s.caller,callee:s.callee});
 }
 assert.deepEqual(receipt.sites,expected.sites);
 assert.equal(receipt.site_count,receipt.sites.length);
 assert(Array.isArray(receipt.distinct_call_edges));
 for(const e of receipt.distinct_call_edges)exactKeys(e,['caller','callee']);
 assert.deepEqual(receipt.distinct_call_edges,[...edges.values()].sort(pairCmp));
 assert.equal(receipt.distinct_edge_count,edges.size);
 return {sites:receipt.site_count,edges:edges.size};
}
