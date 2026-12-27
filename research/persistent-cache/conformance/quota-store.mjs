// Internal worker functions: caller MUST hold the single exclusive directory lock.
// Trusted private directory, cooperative clients, fixed budget per directory.
import fs from 'node:fs';
import path from 'node:path';
import {publish,load,recordPath,cleanupOffline} from './cache-store.mjs';
import {admitCacheRecord,MAX_RECORD} from './cache-admission.mjs';
const pattern=/^[0-9a-f]{64}\.record$/;
function records(root){return fs.readdirSync(root).filter(n=>pattern.test(n)).sort().map(n=>{const p=path.join(root,n),s=fs.lstatSync(p);if(!s.isFile()||s.nlink!==1)throw Error('unexpected record inode');return {p,size:s.size};});}
function sync(root){const fd=fs.openSync(root,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
export function quotaPublish(root,input,expected,budget,hook=()=>{}){
 if(!Number.isSafeInteger(budget)||budget<0)throw new TypeError('invalid budget');
 if(!(input instanceof Uint8Array)||input.buffer instanceof SharedArrayBuffer||input.byteLength>MAX_RECORD)throw new TypeError('invalid input');
 const record=Buffer.from(input);admitCacheRecord(record,expected);
 if(record.length>budget)return false; // no eviction on impossible admission
 cleanupOffline(root); // safe only under the same lock as every writer
 const final=recordPath(root,expected);let entries=records(root),used=entries.reduce((s,e)=>s+e.size,0);
 if(!Number.isSafeInteger(used))throw Error('unsafe accounting');
 const existing=entries.find(e=>e.p===final);
 if(existing&&load(root,expected)!==null&&used<=budget)return true;
 // Reserve staging headroom before writing; deterministic eviction, not LRU.
 // A corrupt existing destination is also removed, so staging is never double counted.
 if(existing){fs.unlinkSync(existing.p);used-=existing.size;entries=entries.filter(e=>e!==existing);}
 for(const e of entries){if(used<=budget-record.length)break;fs.unlinkSync(e.p);used-=e.size;}
 sync(root);
 if(used>budget-record.length)throw Error('quota invariant');
 publish(root,record,expected,hook);return true;
}
export function quotaLoad(root,expected){return load(root,expected);}
export function usage(root){return records(root).reduce((s,e)=>s+e.size,0);}
