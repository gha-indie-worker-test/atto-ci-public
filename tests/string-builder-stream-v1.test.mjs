import test from 'node:test';
import assert from 'node:assert/strict';

// Host-only bounded incremental decoder oracle. The caller owns input until
// success; errors leave both decoder and sink state unchanged.
export function feed(state, chunk, capacity, eof = false) {
  if (!(chunk instanceof Uint8Array) || !Number.isSafeInteger(capacity) ||
      capacity < 0 || capacity > 65536 || chunk.length > 65536 ||
      !Array.isArray(state.pending) || state.pending.length > 3 ||
      !Number.isSafeInteger(state.used) || state.used < 0 || state.used > capacity)
    throw new RangeError('budget');
  const input = [...state.pending, ...chunk];
  let i = 0, scalars = 0;
  while (i < input.length) {
    const first = input[i];
    const width = first < 128 ? 1 : first >= 194 && first <= 223 ? 2 :
      first >= 224 && first <= 239 ? 3 : first >= 240 && first <= 244 ? 4 : 0;
    if (!width) return {status:'encoding', state, input:chunk};
    const available = Math.min(width, input.length-i);
    for (let j=1;j<available;j++) {
      const b = input[i+j];
      if (b < 128 || b > 191 ||
          (j===1 && ((first===224 && b<160)||(first===237 && b>159)||
                     (first===240 && b<144)||(first===244 && b>143))))
        return {status:'encoding', state, input:chunk};
    }
    if (available < width) break;
    i += width; scalars++;
  }
  if (eof && i !== input.length) return {status:'truncated',state,input:chunk};
  if (i > capacity-state.used) return {status:'capacity',state,input:chunk};
  return {status:'ok', state:{used:state.used+i,pending:input.slice(i)},
          output:Uint8Array.from(input.slice(0,i)),scalars};
}
const empty=()=>({used:0,pending:[]});
const encoder=new TextEncoder();
test('every scalar at every nonempty byte split',()=>{
  let splits=0;
  for(let cp=0;cp<=0x10ffff;cp++){
    if(cp>=0xd800&&cp<=0xdfff) continue;
    const bytes=encoder.encode(String.fromCodePoint(cp));
    for(let k=1;k<bytes.length;k++){
      const a=feed(empty(),bytes.subarray(0,k),4);
      assert.equal(a.status,'ok'); assert.equal(a.output.length,0);
      assert.equal(a.state.pending.length,k);
      const b=feed(a.state,bytes.subarray(k),4,true);
      assert.equal(b.status,'ok'); assert.equal(b.scalars,1);
      assert.equal(b.state.used,bytes.length);
      assert.deepEqual(b.output,bytes); assert.equal(b.state.pending.length,0);
      splits++;
    }
  }
  assert.equal(splits,3270528);
});
test('malformed prefix is rejected immediately; retries preserve input and pending',()=>{
  for(const xs of [[0x80],[0xc0],[0xf5],[0xe0,0x9f],[0xed,0xa0],[0xf0,0x8f],[0xf4,0x90],[0xe2,0x41]]){
    const state=empty(), chunk=Uint8Array.from(xs), r=feed(state,chunk,4);
    assert.equal(r.status,'encoding'); assert.equal(r.state,state); assert.equal(r.input,chunk);
  }
  const a=feed(empty(),Uint8Array.of(0xf0,0x9f),4);
  const before=structuredClone(a.state);
  for(const [chunk,cap,eof,status] of [[Uint8Array.of(0x41),4,false,'encoding'],
    [new Uint8Array(),4,true,'truncated'],[Uint8Array.of(0x8c,0x8d),3,true,'capacity']]){
    const r=feed(a.state,chunk,cap,eof);
    assert.equal(r.status,status); assert.equal(r.state,a.state); assert.equal(r.input,chunk);
    assert.deepEqual(a.state,before);
  }
  assert.equal(feed(a.state,Uint8Array.of(0x8c,0x8d),4,true).status,'ok');
});
test('mixed complete and pending scalars commit atomically',()=>{
  const s=empty(), bytes=Uint8Array.of(0x41,0xe2,0x82);
  const a=feed(s,bytes,4); assert.equal(a.status,'ok'); assert.deepEqual([...a.output],[65]);
  assert.deepEqual(a.state,{used:1,pending:[0xe2,0x82]});
  const tail=Uint8Array.of(0xac,0x42);
  const fail=feed(a.state,tail,4,true); assert.equal(fail.status,'capacity');
  assert.equal(fail.state,a.state); assert.equal(fail.input,tail);
  const b=feed(a.state,tail,5,true); assert.equal(b.status,'ok');
  assert.deepEqual([...b.output],[0xe2,0x82,0xac,0x42]); assert.equal(b.scalars,2);
  assert.deepEqual(b.state,{used:5,pending:[]});
});
