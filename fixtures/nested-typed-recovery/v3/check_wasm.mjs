import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const module=new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(module),[]);
const {exports:e}=new WebAssembly.Instance(module);
const offset=Number(e.__heap_base.value);
assert.equal(offset%8,0);
assert(offset+8<=e.memory.buffer.byteLength);
const initialPages=e.memory.buffer.byteLength;
const mem=new DataView(e.memory.buffer);
const lo=-(1n<<63n),hi=(1n<<63n)-1n;
const edge=[lo,lo+1n,-3037000500n,-3037000499n,-2n,-1n,0n,1n,2n,3037000499n,3037000500n,hi-1n,hi];
const sentinels=[lo,73n,hi];
const count=[[0,0,0,0],[0,0,0,0]];
for(const a of edge)for(const b of edge)for(const c of edge)for(const d of edge)for(const prior of sentinels){
  const product=a*b, inner=Number(product<lo||product>hi);
  const sum=(inner?73n:product)+c;
  let value=prior,status=0,route=0;
  if(sum<lo||sum>hi){value=-91n;route=1;}
  else if(d===0n){status=2;route=2;}
  else{const q=sum/d;if(q<lo||q>hi){value=-91n;route=3;}else value=q;}
  mem.setBigInt64(offset,prior,true);
  const actual=e.oreslang_scalar_entry(a,b,c,d,offset);
  assert.deepEqual([actual,mem.getBigInt64(offset,true)],[status,value]);
  count[inner][route]++;
}
assert.equal(e.memory.buffer.byteLength,initialPages);
assert.deepEqual(count,[[38811,8034,3243,105],[27720,5460,2310,0]]);
console.log('NESTED_WASM_PASS calls=85683 inner_ok='+count[0].join(',')+' inner_caught='+count[1].join(','));
