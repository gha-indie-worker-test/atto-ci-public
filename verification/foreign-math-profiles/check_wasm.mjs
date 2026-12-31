import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {instance} = await WebAssembly.instantiate(readFileSync(process.argv[2]));
const {memory,math_wrapping,math_checked,math_cell}=instance.exports;
const ptr=math_cell();
const cell=new DataView(memory.buffer);
const lo=-(1n<<63n),hi=(1n<<63n)-1n;
const v=[lo,lo+1n,-65536n,-42n,-1n,0n,1n,42n,65536n,hi-1n,hi];
const min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b;
let count=0,failures=0;
for(const a of v) for(const b of v) for(const c of v) {
    const mag=a<0n?-a:a;
    const wrap=max(min(b,c),BigInt.asIntN(64,mag));
    for(const prior of [12345n,lo,hi]) {
        cell.setBigInt64(ptr,prior,true);
        const ok=math_checked(a,b,c,ptr);
        assert.equal(ok,Number(a!==lo));
        assert.equal(cell.getBigInt64(ptr,true),ok?max(min(b,c),mag):prior);
        assert.equal(math_wrapping(a,b,c),wrap);
        count++; failures+=1-ok;
    }
    console.log(`${a},${b},${c},${wrap},${a!==lo},${a!==lo?max(min(b,c),mag):12345n}`);
}
assert.equal(count,3993); assert.equal(failures,363);
console.error(`cases=${count} checked_failures=${failures}`);
