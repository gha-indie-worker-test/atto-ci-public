import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveMemoryLayouts,verifyMemoryIr} from './typed_memory_ir_scalar_product_v1.mjs';
const defs=[{id:'inner',fields:[{name:'flag',type:'bool'},{name:'value',type:'i64'}]},
{id:'outer',fields:[{name:'tag',type:'u16'},{name:'payload',type:'inner'},{name:'tail',type:'i32'}]}];
const paths=[['tag'],['payload','flag'],['payload','value'],['tail']];
const op=(op,fields={})=>({op,...fields});
const store=(op)=>({op,store:'s'});
const field=(op,path)=>({op,store:'s',path});
const start=[op('alloc',{store:'s',type:'outer'}),store('begin')];
const init=paths.map(p=>field('init',p));
const destroy=[store('destroy_begin'),...paths.toReversed().map(p=>field('drop_field',p)),store('destroy_end')];
const end=[...destroy,store('free')];
const make=(blocks)=>({version:'atto.memory-ir.scalar-product.v1',actor:'a',types:structuredClone(defs),entry:'entry',blocks});
const block=(id,ops,next=[])=>({id,ops,next});
const success=[...start,...init,store('commit'),op('slot',{slot:'p',type:'outer'}),op('bind',{slot:'p',store:'s'}),op('copy_field',{slot:'p',path:['payload','value']}),op('detach',{slot:'p'}),op('end_slot',{slot:'p'}),...end];
const reject=p=>assert.throws(()=>verifyMemoryIr(p),/E_MEMORY_IR|E_TYPED_POINTER_CFG/);
test('nested layout derives offsets and tail padding from existing ABI scalar widths',()=>{
 const l=deriveMemoryLayouts(defs).get('outer');
 assert.equal(l.size,32n);assert.equal(l.align,8n);
 assert.deepEqual(l.leaves.map(f=>f.offset),[0n,8n,16n,24n]);
 const result=verifyMemoryIr(make([block('entry',success)]));
 assert.equal(result.projections[0].offset,16);assert.equal(result.projections[0].scalar,'i64');
});
test('every partially initialized prefix has a reverse rollback and separate success path',()=>{
 for(let n=0;n<=paths.length;n++){
   const p=make([block('entry',[...start,...init.slice(0,n)],['success','failure']),
      block('success',[...init.slice(n),store('commit'),...end]),
      block('failure',[...paths.slice(0,n).toReversed().map(p=>field('rollback_field',p)),store('abort'),store('free')])]);
   assert.equal(verifyMemoryIr(p).exits,2);
   if(n>0){p.blocks[2].ops.shift();reject(p);}
 }
});
test('reject incorrect layout, stale authority, forged projection and missing destruction',()=>{
 for(const mutate of [
   p=>p.types[0].fields.push({name:'cycle',type:'outer'}),
   p=>p.types[0].fields.push({name:'raw',type:'ref32'}),
   p=>p.types[0].fields.push({name:'flag',type:'i64'}),
   p=>p.blocks[0].ops[0].size=32,
   p=>p.blocks[0].ops.find(o=>o.op==='copy_field').path=['payload'],
   p=>p.blocks[0].ops.find(o=>o.op==='copy_field').offset=16,
   p=>p.blocks[0].ops.find(o=>o.op==='slot').type='inner',
   p=>p.blocks[0].ops.splice(p.blocks[0].ops.findIndex(o=>o.op==='detach'),1),
   p=>p.blocks[0].ops.splice(p.blocks[0].ops.findIndex(o=>o.op==='drop_field'),1),
   p=>p.blocks[0].ops.find(o=>o.op==='drop_field').path=['tag'],
   p=>p.blocks[0].ops.find(o=>o.op==='init').path=['tail'],
   p=>p.blocks[0].ops.find(o=>o.op==='bind').actor='foreign',
   p=>p.blocks[0].ops.push(store('free')),
   p=>p.blocks[0].ops.push({op:'escape',slot:'p'}),
   p=>p.blocks[0].next=['entry'],
 ]){
   const p=make([block('entry',structuredClone(success))]);mutate(p);reject(p);
 }
});
test('joins preserve initialized field identities and reject unequal branch state',()=>{
 const p=make([block('entry',start,['a','b']),block('a',init,['join']),block('b',init,['join']),block('join',[store('commit'),...end])]);
 assert.equal(verifyMemoryIr(p).blocks,4);
 p.blocks[2].ops=init.slice(0,3);reject(p);
});
test('reconstruction uses same storage and rejects an old bound slot',()=>{
 const cycle=success.slice(1,-1);
 const good=make([block('entry',[...success.slice(0,-1),...cycle.filter(o=>o.op!=='slot'&&o.op!=='end_slot'&&o.op!=='bind'&&o.op!=='copy_field'&&o.op!=='detach'),store('free')])]);
 assert.equal(verifyMemoryIr(good).exits,1);
 const bad=make([block('entry',structuredClone(success))]);bad.blocks[0].ops.splice(bad.blocks[0].ops.findIndex(o=>o.op==='detach'),2);reject(bad);
});

test('cached declarations cannot bypass nested field path limit',()=>{
 const d=[{id:'t0',fields:[{name:'f',type:'i64'}]}];
 for(let i=1;i<17;i++)d.push({id:'t'+i,fields:[{name:'f',type:'t'+(i-1)}]});
 assert.throws(()=>deriveMemoryLayouts(d),/E_MEMORY_IR/);
 assert.throws(()=>deriveMemoryLayouts(d.toReversed()),/E_MEMORY_IR/);
});

test('projection receipt binds exact owner and generation across reconstruction',()=>{
 const body=[...start,...init,store('commit'),op('slot',{slot:'p',type:'outer'}),
   op('bind',{slot:'p',store:'s'}),op('copy_field',{slot:'p',path:['payload','value']}),op('detach',{slot:'p'}),
   ...destroy,store('begin'),...init,store('commit'),op('bind',{slot:'p',store:'s'}),
   op('copy_field',{slot:'p',path:['payload','value']}),op('detach',{slot:'p'}),op('end_slot',{slot:'p'}),...end];
 const receipt=verifyMemoryIr(make([block('entry',body)]));
 assert.deepEqual(receipt.projections.map(p=>[p.slot,p.store,p.generation,p.offset,p.size,p.align]),[
   ['p','s',1,16,8,8],['p','s',2,16,8,8]]);
 for(const p of receipt.projections){
   assert.equal(body[p.sourceOperation].op,'copy_field');
   assert.throws(()=>{p.store='foreign';},TypeError);
   assert.throws(()=>{p.path[0]='forged';},TypeError);
 }
 assert.throws(()=>receipt.projections.pop(),TypeError);
 assert.throws(()=>{receipt.layouts[0].leaves[0].offset=999;},TypeError);
});
test('same nominal layout does not conflate distinct owners or branch sites',()=>{
 const other=o=>({...o,store:'t'});
 const owner2=[...start,...init,store('commit')].map(other);
 const entry=[...start,...init,store('commit'),...owner2,op('slot',{slot:'p',type:'outer'})];
 const branch=s=>[op('bind',{slot:'p',store:s}),op('copy_field',{slot:'p',path:['tag']}),op('detach',{slot:'p'})];
 const p=make([block('entry',entry,['left','right']),block('right',branch('t'),['join']),
   block('left',branch('s'),['join']),block('join',[op('end_slot',{slot:'p'}),...end,...end.map(other)])]);
 const receipt=verifyMemoryIr(p);
 assert.deepEqual(receipt.projections.map(w=>[w.block,w.store,w.generation,w.offset,w.size,w.align]),[
   ['right','t',1,0,2,2],['left','s',1,0,2,2]]);
 p.blocks[1].ops[0].store='unknown';reject(p);
});
