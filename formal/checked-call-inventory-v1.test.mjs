import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyInventory} from './checked-call-inventory-v1.mjs';
const source=Buffer.from('fnc id(int x):int{return x;} fnc add(int a,int b):int{return a+b;} fnc main():int{return add(id(20),id(22));}');
const caller='__root__.main/0',id='__root__.id/1',add='__root__.add/2';
const fixture=(scope)=>({scope,procedures:[add,id,caller],sites:(scope==='checked-scalar-ir'?[add,id,id]:[id,id,add]).map((callee,ordinal)=>({caller,callee,ordinal,relation:'call',guard:'unproved'}))});
const receipt=(e)=>({version:'atto-static-call-sites/v1',unit:'sha256:'+createHash('sha256').update(source).digest('hex'),scope:e.scope,call_sites_complete:true,communication_complete:false,procedures:[...e.procedures],sites:structuredClone(e.sites),distinct_call_edges:[{caller,callee:add},{caller,callee:id}],site_count:3,distinct_edge_count:2});
test('scope-specific ordinals preserve common multiplicity',()=>{for(const scope of ['checked-scalar-ir','verified-scalar-cfg']){const e=fixture(scope);assert.deepEqual(verifyInventory(receipt(e),source,e),{sites:3,edges:2});}});
test('independent expectation rejects self-consistent omissions and adversarial metadata',()=>{
 const e=fixture('checked-scalar-ir');
 const mutants=[
 r=>{r.sites.pop();r.site_count--},
 r=>{r.sites.push({...r.sites[2]});r.site_count++},
 r=>{r.sites[2].ordinal=3},
 r=>{r.sites[2].callee=add},
 r=>{r.sites[1].caller=id},
 r=>{r.distinct_call_edges.pop();r.distinct_edge_count--},
 r=>{r.distinct_edge_count=3},
 r=>{r.site_count=0},
 r=>{r.communication_complete=true},
 r=>{r.call_sites_complete=false},
 r=>{r.scope='verified-scalar-cfg'},
 r=>{r.unit='sha256:'+'0'.repeat(64)},
 r=>{r.procedures.reverse()},
 r=>{r.procedures.push(id)},
 r=>{r.sites[0].relation='DATA'},
 r=>{r.sites[0].guard='proved'},
 r=>{r.sites[0].dynamic_count=1},
 ];
 for(const mutate of mutants){const r=receipt(e);mutate(r);assert.throws(()=>verifyInventory(r,source,e));}
 assert.throws(()=>verifyInventory(receipt(e),Buffer.concat([source,Buffer.from(' ')]),e));
 assert.throws(()=>verifyInventory(receipt(e),source,fixture('verified-scalar-cfg')));
 console.log('CALL_INVENTORY_REJECTION_CONTROLS=19');
});
