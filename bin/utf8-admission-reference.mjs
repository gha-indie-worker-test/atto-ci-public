// Native library reference only; no Atto compiler execution claim.
import assert from 'node:assert/strict';
import {isUtf8} from 'node:buffer';
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const valid=b=>{try{decoder.decode(b);return true;}catch{return false;}};
let checked=0,accepted=0;
function check(b,want){assert.equal(isUtf8(b),want);assert.equal(valid(b),want);checked++;if(want)accepted++;}
for(let a=0;a<256;a++){
 check(Buffer.from([a]),a<128);
 for(let b=0;b<256;b++)check(Buffer.from([a,b]),(a<128&&b<128)||(a>=194&&a<=223&&b>=128&&b<=191));
}
const bad=[[0x80],[0xff],[0xc0,0xaf],[0xc2],[0xe0,0x80,0xaf],[0xed,0xa0,0x80],
 [0xf0,0x80,0x80,0xaf],[0xf4,0x90,0x80,0x80],[0xf5,0x80,0x80,0x80],[0xe2,0x82]];
for(const b of bad)check(Buffer.from(b),false);
let scalars=0;
const parts=[];
for(let cp=0;cp<=0x10ffff;cp++){
 if(cp>=0xd800&&cp<=0xdfff)continue;
 parts.push(String.fromCodePoint(cp));scalars++;
}
const all=parts.join(''),encoded=Buffer.from(all);
assert.equal(isUtf8(encoded),true);assert.equal(decoder.decode(encoded),all);
assert.deepEqual(Buffer.from(decoder.decode(encoded)),encoded);
assert.equal(scalars,1112064);assert.equal(checked,65802);assert.equal(accepted,18432);
console.log(JSON.stringify({subject:'native_library_reference',engine:'node',checked,accepted,scalars,backend_execution:'NOT_EXECUTED'}));
