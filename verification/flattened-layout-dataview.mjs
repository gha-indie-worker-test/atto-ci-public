// HOST_MODEL_ONLY: JavaScript DataView reference, not Atto-generated JS.
import assert from 'node:assert/strict';
const OFF=[0,8,16], WIDTH=[1,8,4], MAX=(1n<<64n)-1n;
const patterns=[0n,1n,0x55n,0xaan,(1n<<63n)-1n,MAX];
function store(b,cap,count,index,field,value) {
    if ([cap,count,index,value].some(x=>typeof x!=='bigint') || cap<0n || cap>BigInt(b.byteLength) || count<0n || index<0n || index>=count || !Number.isInteger(field) || field<0 || field>=3 || count>cap/24n || value<0n || value>MAX) return false;
    const width=WIDTH[field]; if(value >= 1n<<BigInt(width*8)) return false;
    const p=Number(index*24n+BigInt(OFF[field]));
    if(field===0)b.setUint8(p,Number(value)); else if(field===1)b.setBigUint64(p,value,true); else b.setUint32(p,Number(value),true);
    return true;
}
function init(b) {
    for(let j=0;j<b.byteLength;j++) b.setUint8(j,0xa5);
    const rows=Array.from({length:3},(_,i)=>[BigInt(i+1),MAX-BigInt(i),0x12345678n+BigInt(i)]);
    for(let i=0;i<3;i++)for(let f=0;f<3;f++)assert.ok(store(b,72n,3n,BigInt(i),f,rows[i][f]));
    return rows;
}
function check(b,rows) {
    for(let i=0;i<3;i++) {
        const p=24*i;
        assert.deepEqual([BigInt(b.getUint8(p)),b.getBigUint64(p+8,true),BigInt(b.getUint32(p+16,true))],rows[i]);
        for(let j=1;j<8;j++)assert.equal(b.getUint8(p+j),0xa5);
        for(let j=20;j<24;j++)assert.equal(b.getUint8(p+j),0xa5);
    }
}
const b=new DataView(new ArrayBuffer(72));let passed=0;
for(let i=0;i<3;i++)for(let f=0;f<3;f++)for(const pattern of patterns){
    const rows=init(b),v=pattern&((1n<<BigInt(WIDTH[f]*8))-1n);
    rows[i][f]=v;assert.ok(store(b,72n,3n,BigInt(i),f,v));check(b,rows);passed++;
}
const rows=init(b);
for(const d of [[72n,3n,-1n,0,0n],[72n,3n,3n,0,0n],[72n,3n,(1n<<63n)-1n,0,0n],[72n,3n,0n,3,0n],[72n,3n,0n,0,256n],[72n,3n,0n,2,4294967296n],[71n,3n,0n,1,0n],[72n,MAX,0n,1,0n],[72n,0n,0n,1,0n]]){assert.equal(store(b,...d),false);check(b,rows);passed++;}
assert.equal(passed,63);console.log('HOST_MODEL_ONLY js cases='+passed);
