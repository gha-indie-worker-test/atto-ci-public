// Independent JS host codec, exact unsigned 64-bit values via BigInt.
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
const build=Uint8Array.from({length:32},(_,i)=>i+1);
const table=Uint32Array.from({length:256},(_,i)=>{for(let b=0;b<8;b++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0;});
function crc(data,start,end){let c=0xffffffff;for(let i=start;i<end;i++)c=(c>>>8)^table[(c^data[i])&255];return (~c)>>>0;}
const fail=s=>[s,7n,9n];
function decode(b){
    if(b.length<78)return fail(0);if(b.length!==78)return fail(1);
    const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
    if(v.getUint32(0,true)!==0x31445441||v.getUint32(4,true)!==0x201)return fail(1);
    for(const [o,k] of [[40,1],[55,2]])if(b[o]!==k||v.getUint16(o+1,true)!==8||v.getUint32(o+11,true)!==crc(b,o,o+11))return fail(1);
    if(v.getUint32(70,true)!==0x454e4f44||v.getUint32(74,true)!==crc(b,0,74))return fail(1);
    if(!build.every((x,i)=>x===b[8+i]))return fail(2);
    return [3,v.getBigUint64(43,true),v.getBigUint64(58,true)];
}
function encode(a,g){
    const b=new Uint8Array(78),v=new DataView(b.buffer);
    v.setUint32(0,0x31445441,true);v.setUint32(4,0x201,true);b.set(build,8);
    for(const [o,k,x] of [[40,1,a],[55,2,g]]){b[o]=k;v.setUint16(o+1,8,true);v.setBigUint64(o+3,x,true);v.setUint32(o+11,crc(b,o,o+11),true);}
    v.setUint32(70,0x454e4f44,true);v.setUint32(74,crc(b,0,74),true);return b;
}
let count=0,positive=0;
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    const p=line.split(' ');assert.equal(p.length,4);assert.match(p[3],/^(?:[0-9a-f]{2})*$/);
    const expected=[Number(p[0]),BigInt(p[1]),BigInt(p[2])],data=Uint8Array.from(Buffer.from(p[3],'hex'));
    assert.deepEqual(decode(data),expected,`decode ${count}`);
    if(expected[0]===3){assert.deepEqual(encode(expected[1],expected[2]),data,`encode ${count}`);positive++;}count++;
}
assert.equal(count,66543);assert.equal(positive,49);
console.log(`${count} decode vectors; ${positive} byte-identical encodes`);
