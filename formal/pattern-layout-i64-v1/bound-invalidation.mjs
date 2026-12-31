import {verifyInvalidationCertificate} from './invalidation-certificate.mjs';
// Input contract: ordinary JSON-decoded data, not arbitrary JS objects/proxies.
// Expected context MUST come independently from the consumer's trusted snapshot.
// Digests are identity fields; this checker does not authenticate or recompute them.
const keys=['schema','producer','profile','oldSource','newSource','compiler','config','nodes','oldEdges','newEdges','seeds'];
const hash=x=>typeof x==='string'&&x.length===64&&!/[^0-9a-f]/.test(x);
const id=x=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[^A-Za-z0-9_.:/@-]/.test(x);
function record(x,ks){
    return x!==null&&typeof x==='object'&&!Array.isArray(x)&&
        (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null)&&
        Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
}
function dense(a,max){
    if(!Array.isArray(a)||a.length>max)return false;
    for(let i=0;i<a.length;i++)if(!Object.hasOwn(a,i))return false;
    return true;
}
const index=(x,n)=>Number.isSafeInteger(x)&&x>=0&&x<n&&!Object.is(x,-0);
function orderedIndices(a,n){
    return dense(a,n)&&a.every((x,i)=>index(x,n)&&(i===0||a[i-1]<x));
}
function orderedEdges(a,n){
    return dense(a,65536)&&a.every((e,i)=>dense(e,2)&&e.length===2&&
        index(e[0],n)&&index(e[1],n)&&(i===0||a[i-1][0]<e[0]||
        (a[i-1][0]===e[0]&&a[i-1][1]<e[1])));
}
export function canonicalContext(x){
    if(!record(x,keys)||x.schema!=='atto.invalidation.context.v1'||!id(x.producer)||!id(x.profile)||
        ![x.oldSource,x.newSource,x.compiler,x.config].every(hash)||!dense(x.nodes,4096)||
        !x.nodes.every((s,i)=>id(s)&&(i===0||x.nodes[i-1]<s)))return null;
    const n=x.nodes.length;
    if(!orderedEdges(x.oldEdges,n)||!orderedEdges(x.newEdges,n)||
        x.oldEdges.length+x.newEdges.length>65536||!orderedIndices(x.seeds,n))return null;
    // Explicit field order and ordered inventories: canonical JSON, not a hash shortcut.
    return JSON.stringify(keys.map(k=>x[k]));
}
export function verifyBoundInvalidation(expected,receipt){
    if(!record(receipt,['context','certificate']))return false;
    const a=canonicalContext(expected),b=canonicalContext(receipt.context);
    if(a===null||b===null||a!==b)return false;
    const x=receipt.context;
    return verifyInvalidationCertificate(x.nodes.length,x.oldEdges,x.newEdges,x.seeds,receipt.certificate);
}
