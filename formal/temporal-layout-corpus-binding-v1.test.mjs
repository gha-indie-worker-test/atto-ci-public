import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const suites=[
 ['time-index-storage-sizing-v1','storage',34,{fenwick_storage_bytes:2,segment_storage_bytes:2,tree_storage_offset:3}],
 ['time-index-strided-storage-v1','layout',44,{align_storage_bytes:3,strided_storage_bytes:3,strided_storage_offset:4}],
 ['time-index-aligned-layout-v1','aligned',46,{layout_stride:2,layout_storage_bytes:4,layout_node_offset:5}],
];
function expectedSource(prefix,rows,arity,count){
 assert.equal(rows.length,count);
 const integer=s=>{assert.equal(typeof s,'string');assert.match(s,/^(0|-?[1-9][0-9]*)$/);const n=BigInt(s);assert.ok(n>=-(1n<<63n)&&n<1n<<63n);return s;};
 const assertions=rows.map((r,i)=>{
   assert.deepEqual(Object.keys(r).sort(),['args','expected','fn']);
   assert.ok(Object.hasOwn(arity,r.fn));assert.equal(r.args.length,arity[r.fn]);
   const call='time_'+r.fn+'('+r.args.map(integer).join(', ')+')';
   const condition=r.expected===null?prefix+'_none('+call+')':prefix+'_some('+call+', '+integer(r.expected)+')';
   return '  if '+condition+' eq false then return '+(i+1)+'; fi';
 });
 return '\nfnc '+prefix+'_some(Option<int> v, int expected) -> bool {\n  return match v over\n    on Some(item) -> { return item eq expected; }\n    on None -> { return false; }\n  end;\n}\nfnc '+prefix+'_none(Option<int> v) -> bool {\n  return match v over\n    on Some(item) -> { return false; }\n    on None -> { return true; }\n  end;\n}\npub fnc main() -> int {\n'+assertions.join('\n')+'\n  return 100;\n}\n';
}
for(const [name,prefix,count,arity] of suites){
 const dir=new URL('../fixtures/'+name+'/',import.meta.url);
 const rows=JSON.parse(readFileSync(new URL('vectors.json',dir),'utf8'));
 const source=readFileSync(new URL('main-suffix.atto',dir),'utf8');
 test(name+' exact row-to-guest binding',()=>assert.equal(source,expectedSource(prefix,rows,arity,count)));
 test(name+' rejects changed expectation, duplicated case and vacuous helper',()=>{
   const mutated=structuredClone(rows);
   mutated[0].expected=mutated[0].expected===null?'0':null;
   assert.notEqual(source,expectedSource(prefix,mutated,arity,count));
   const duplicate=structuredClone(rows);duplicate[1]=duplicate[0];
   assert.notEqual(source,expectedSource(prefix,duplicate,arity,count));
   const vacuous=source.replace('return item eq expected;','return true;');
   assert.notEqual(vacuous,expectedSource(prefix,rows,arity,count));
   const renumbered=source.replace('then return 2;','then return 1;');
   assert.notEqual(renumbered,expectedSource(prefix,rows,arity,count));
   const malformed=structuredClone(rows);malformed[0].args[0]='01';
   assert.throws(()=>expectedSource(prefix,malformed,arity,count));
 });
}
