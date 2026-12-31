// Trusted test fixture generator; JS oracle is not production admission.
import { readFileSync } from 'node:fs';
import { encode, decode } from './supervisor-control-wire-v1-reference.mjs';
const corpus=JSON.parse(readFileSync(new URL('./supervisor-control-wire-v1-vectors.json',import.meta.url),'utf8'));
const hex=b=>Buffer.from(b).toString('hex');
const emit=(raw,v)=>console.log(v?['A',hex(raw),hex(v.child),v.childGeneration,hex(v.parent),v.parentGeneration,v.sequence,v.reason].join('\t'):['R',hex(raw)].join('\t'));
for(const v of corpus.positive) {
    const raw=Buffer.from(v.hex,'hex'), d=decode(raw);
    if(hex(d.child)!==v.child||hex(d.parent)!==v.supervisor||String(d.childGeneration)!==v.child_generation||
       String(d.parentGeneration)!==v.supervisor_generation||String(d.sequence)!==v.sequence||d.reason!==v.reason||
       hex(encode(d))!==v.hex)throw Error(v.id);
    emit(raw,d);
    for(let i=0;i<raw.length;i++)emit(raw.subarray(0,i),null);
}
for(const v of corpus.negative) {
    const raw=Buffer.from(v.hex,'hex');let d;
    try{d=decode(raw)}catch{d=null}
    if(d)throw Error(v.id);emit(raw,null);
}
// Exhaust all one-byte replacements of the two extreme-width fixtures.
const minimum="980101c410"+"01".repeat(16)+"01c410"+"02".repeat(16)+"010101";
const maximum="980101c410"+"01".repeat(16)+"cf"+"ff".repeat(8)+"c410"+"02".repeat(16)+"cf"+"ff".repeat(8)+"cf"+"ff".repeat(8)+"04";
for(const h of [minimum,maximum]) {
    const raw=Buffer.from(h,'hex'), d=decode(raw);
    if(hex(encode(d))!==h || (raw.length!==43&&raw.length!==67))throw Error('extreme golden');
    emit(raw,d);
    for(let i=0;i<raw.length;i++)emit(raw.subarray(0,i),null);
    for(let i=0;i<raw.length;i++)for(let x=0;x<256;x++)if(x!==raw[i]){
        const b=Buffer.from(raw);b[i]=x;let d;
        try{d=decode(b)}catch{d=null}
        if(d&&hex(encode(d))!==hex(b))throw Error('oracle noncanonical');
        emit(b,d);
    }
}
