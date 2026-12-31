// Proposed verifier only. The expected context MUST come from a trusted
// resolver/build manifest, independently of the untrusted cache record.
import {createHash,timingSafeEqual} from 'node:crypto';
import {decodeIdentity} from './decode.mjs';
const MAGIC=Buffer.from('ATTO-CACHE-V1\0','ascii');
export const MAX_ARTIFACT=16*1024*1024;
export const MAX_IDENTITY=65536;
const HEADER=MAGIC.length+8+32*3;
export const MAX_RECORD=HEADER+MAX_IDENTITY+MAX_ARTIFACT;
function need(ok){if(!ok)throw new TypeError('cache admission rejected');}
function bytes(value,max){
 need(value instanceof Uint8Array && !(value.buffer instanceof SharedArrayBuffer) && value.byteLength<=max);
 return Buffer.from(value); // private copy, no retained aliases
}
function digest(value){need(typeof value==='string'&&/^[0-9a-f]{64}$/.test(value));return Buffer.from(value,'hex');}
function equal(a,b){return a.length===b.length&&timingSafeEqual(a,b);}
export function admitCacheRecord(input,expected){
 need(expected!==null&&typeof expected==='object');
 const identity=bytes(expected.identity,MAX_IDENTITY);
 decodeIdentity(identity);
 const build=digest(expected.compiler),target=digest(expected.target),source=digest(expected.inputs),artifactDigest=digest(expected.artifact);
 const record=bytes(input,MAX_RECORD);let p=0;
 function take(n){need(Number.isSafeInteger(n)&&n>=0&&n<=record.length-p);const v=record.subarray(p,p+n);p+=n;return v;}
 const u32=()=>take(4).readUInt32BE();
 need(equal(take(MAGIC.length),MAGIC));
 const idLen=u32(),artifactLen=u32();
 need(idLen>0&&idLen<=MAX_IDENTITY&&artifactLen>0&&artifactLen<=MAX_ARTIFACT);
 need(equal(take(32),build)&&equal(take(32),target)&&equal(take(32),source));
 const receivedIdentity=take(idLen);need(equal(receivedIdentity,identity));
 // Equality to the separately validated canonical identity establishes syntax.
 const artifact=take(artifactLen);need(p===record.length);
 need(equal(createHash('sha256').update(artifact).digest(),artifactDigest));
 return Buffer.from(artifact); // owned result; caller may mutate it independently
}
