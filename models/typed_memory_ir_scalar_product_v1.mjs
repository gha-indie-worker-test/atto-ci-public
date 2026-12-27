// Candidate shared typed memory IR, restricted to inline scalar products.
// Trusted structured compiler fixtures, not a hostile JSON parser or allocator.
import {TYPES, alignUp} from '../verification/data-layout-abi-v1.mjs';
import {verifyTypedPointerCfgWithWitnesses} from './typed_pointer_cfg_v1.mjs';
const fail=m=>{throw new Error('E_MEMORY_IR: '+m);};
const need=(b,m)=>{if(!b)fail(m);};
const ident=x=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function exact(x,keys){
  need(object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)),'unexpected descriptor fields');
}
const bounded=(a,n)=>Array.isArray(a)&&a.length>0&&a.length<=n;
const scalars=new Set(['bool','i8','u8','i16','u16','i32','u32','i64','u64','f32','f64','char32']);
export function deriveMemoryLayouts(declarations){
  need(bounded(declarations,64),'type declaration budget');
  const defs=new Map(),layouts=new Map(),visiting=new Set();
  for(const d of declarations){
    exact(d,['id','fields']);
    need(ident(d.id)&&!scalars.has(d.id)&&!defs.has(d.id)&&bounded(d.fields,32),'invalid nominal declaration');
    const names=new Set();
    for(const f of d.fields){
      exact(f,['name','type']);
      need(ident(f.name)&&ident(f.type)&&!names.has(f.name),'invalid or duplicate field');
      names.add(f.name);
    }
    defs.set(d.id,d);
  }
  function resolve(id,depth){
    need(depth<=16,'inline nesting budget');
    if(layouts.has(id))return layouts.get(id);
    need(defs.has(id)&&!visiting.has(id),'unknown type or inline layout cycle');
    visiting.add(id);
    let size=0n,align=1n;
    const leaves=[];
    for(const f of defs.get(id).fields){
      const child=scalars.has(f.type)?{...TYPES[f.type],leaves:[{path:[],type:f.type,offset:0n}]}:resolve(f.type,depth+1);
      const offset=alignUp(size,child.align);
      for(const l of child.leaves){
        need(leaves.length<32&&l.path.length<16,'flattened leaf or nesting budget');
        leaves.push(Object.freeze({path:Object.freeze([f.name,...l.path]),type:l.type,offset:offset+l.offset}));
      }
      size=offset+child.size;
      if(child.align>align)align=child.align;
      need(size<=1048576n,'object extent budget');
    }
    size=alignUp(size,align);need(size<=1048576n,'padded extent budget');
    const layout=Object.freeze({id,size,align,leaves:Object.freeze(leaves)});
    visiting.delete(id);layouts.set(id,layout);return layout;
  }
  for(const id of defs.keys())resolve(id,1);
  return layouts;
}
const signatures={
  alloc:['op','store','type'],begin:['op','store'],init:['op','store','path'],commit:['op','store'],
  rollback_field:['op','store','path'],abort:['op','store'],slot:['op','slot','type'],
  bind:['op','slot','store'],copy_field:['op','slot','path'],detach:['op','slot'],end_slot:['op','slot'],
  destroy_begin:['op','store'],drop_field:['op','store','path'],destroy_end:['op','store'],free:['op','store']
};
export function verifyMemoryIr(program){
  exact(program,['version','actor','types','entry','blocks']);
  need(program.version==='atto.memory-ir.scalar-product.v1'&&ident(program.actor)&&ident(program.entry)&&bounded(program.blocks,128),'invalid envelope');
  const layouts=deriveMemoryLayouts(program.types),stores=new Map(),slots=new Map(),blocks=new Map();
  for(const b of program.blocks){
    exact(b,['id','ops','next']);
    need(ident(b.id)&&!blocks.has(b.id)&&Array.isArray(b.ops)&&b.ops.length<=128&&Array.isArray(b.next)&&b.next.length<=2&&new Set(b.next).size===b.next.length&&b.next.every(ident),'invalid block');
    blocks.set(b.id,b);
    for(const o of b.ops){
      need(object(o)&&typeof o.op==='string'&&Object.hasOwn(signatures,o.op),'unknown operation');
      exact(o,signatures[o.op]);
      for(const k of ['store','slot','type'])if(Object.hasOwn(o,k))need(ident(o[k]),'invalid authority identifier');
      if(Object.hasOwn(o,'path'))need(bounded(o.path,16)&&o.path.every(ident),'invalid field path');
      if(o.op==='alloc'||o.op==='slot'){
        const table=o.op==='alloc'?stores:slots,key=o.op==='alloc'?o.store:o.slot;
        need(layouts.has(o.type)&&!table.has(key),'duplicate authority or unknown type');
        table.set(key,layouts.get(o.type));
      }
    }
  }
  // Conservative closed DAG only. This is not loop or dynamic generation inference.
  need(blocks.has(program.entry),'missing entry');
  const active=new Set(),done=new Set();
  function visit(id){
    need(blocks.has(id)&&!active.has(id),'missing successor or cyclic CFG');
    if(done.has(id))return;
    active.add(id);for(const n of blocks.get(id).next)visit(n);active.delete(id);done.add(id);
  }
  visit(program.entry);need(done.size===blocks.size,'unreachable block');
  const projected=[];
  function leaf(layout,path){
    need(layout,'unknown layout');
    const i=layout.leaves.findIndex(l=>l.path.length===path.length&&l.path.every((v,j)=>v===path[j]));
    need(i>=0,'unknown field path');return i;
  }
  const lowered=program.blocks.map(b=>{
    const ops=[];
    let dropping=null,index=-1;
    for(const [sourceOperation,o] of b.ops.entries()){
      const layout=stores.get(o.store);
      // A destruction plan is atomic in v1 only after explicit reverse logical
      // leaf cleanup in one block. No calls or new capabilities within it.
      if(dropping!==null){
        need(o.store===dropping,'interleaved destruction');
        if(o.op==='drop_field'){
          need(index>=0&&leaf(layout,o.path)===index,'destruction order');index--;continue;
        }
        need(o.op==='destroy_end'&&index===-1,'incomplete destruction');
        ops.push({op:'destroy',store:o.store});dropping=null;continue;
      }
      switch(o.op){
        case 'destroy_begin':
          need(layout,'unknown destruction authority');dropping=o.store;index=layout.leaves.length-1;break;
        case 'drop_field':case 'destroy_end':fail('destruction outside begin/end');break;
        case 'alloc':
          ops.push({...o,size:Number(layout.size),align:Number(layout.align)});break;
        case 'init':case 'rollback_field':
          ops.push({op:o.op,store:o.store,field:leaf(layout,o.path)});break;
        case 'copy_field':{
          const sl=slots.get(o.slot),i=leaf(sl,o.path),l=sl.leaves[i];
          projected.push(Object.freeze({block:b.id,sourceOperation,loweredOperation:ops.length,slot:o.slot,type:sl.id,path:l.path,offset:Number(l.offset),scalar:l.type,size:Number(TYPES[l.type].size),align:Number(TYPES[l.type].align)}));
          ops.push({op:'copy_read',slot:o.slot});break;
        }
        default:ops.push({...o});
      }
    }
    need(dropping===null,'destruction crosses block boundary');
    return {id:b.id,ops,next:[...b.next]};
  });
  // Existing lifecycle replay independently checks live/empty/retired state,
  // exact CFG joins, generations, initialization/rollback and slot provenance.
  const {blocks:verifiedBlocks,exits,reads}=verifyTypedPointerCfgWithWitnesses({actor:program.actor,entry:program.entry,blocks:lowered,
    types:[...layouts.values()].map(l=>({id:l.id,size:Number(l.size),align:Number(l.align),fields:l.leaves.length,copy:true}))});
  const bySite=new Map(reads.map(r=>[r.block+':'+r.operation,r]));
  need(bySite.size===reads.length&&reads.length===projected.length,'projection receipt mismatch');
  const projections=projected.map(p=>{
    const site=p.block+':'+p.loweredOperation;
    const witness=bySite.get(site);
    need(witness&&witness.slot===p.slot&&witness.type===p.type,'projection authority mismatch');
    bySite.delete(site);
    const layout=stores.get(witness.store);
    need(layout&&layout.id===p.type&&p.offset%p.align===0&&p.size<=Number(layout.size)-p.offset,'projection geometry mismatch');
    return Object.freeze({...p,store:witness.store,generation:witness.generation});
  });
  need(bySite.size===0,'unmatched lifecycle reads');
  return Object.freeze({profile:program.version,blocks:verifiedBlocks,exits,layouts:Object.freeze([...layouts.values()].map(l=>Object.freeze({
    id:l.id,size:Number(l.size),align:Number(l.align),leaves:Object.freeze(l.leaves.map(f=>Object.freeze({...f,offset:Number(f.offset)})))
  }))),projections:Object.freeze(projections)});
}
