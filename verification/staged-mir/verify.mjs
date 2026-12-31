import fs from 'node:fs';
import assert from 'node:assert/strict';
const base = new URL('.', import.meta.url);
const {instance} = await WebAssembly.instantiate(fs.readFileSync(new URL('staged_mir.wasm',base)));
const e=instance.exports;
const slots=new BigInt64Array(e.memory.buffer,e.input_ptr(),4),out=new BigInt64Array(e.memory.buffer,e.output_ptr(),4),imm=new BigInt64Array(e.memory.buffer,e.immediate_ptr(),8);
const op=new Uint32Array(e.memory.buffer,e.opcode_ptr(),8),dst=new Uint32Array(e.memory.buffer,e.destination_ptr(),8),src=new Uint32Array(e.memory.buffer,e.source_ptr(),8);
const cases=JSON.parse(fs.readFileSync(new URL('cases.json',base),'utf8')),counts=[0,0,0,0,0];
for(const [initial,ops,args,want,expected] of cases){
  slots.set(initial.map(BigInt));
  for(let i=0;i<8;i++){const [o,d,s,k]=ops[i];op[i]=o;dst[i]=d;src[i]=s;imm[i]=BigInt(k);}
  const actual=e.execute(...args);
  assert.equal(actual,want);assert.deepEqual(Array.from(out,String),expected);counts[actual]++;
}
console.log(JSON.stringify({wasm_cases:cases.length,statuses:counts}));
