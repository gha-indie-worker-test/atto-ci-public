// Linux/POSIX reference; root must be an existing trusted, private directory.
// All writers cooperate. Not safe against hostile directory renames or writers.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {admitCacheRecord,MAX_RECORD,MAX_IDENTITY} from './cache-admission.mjs';
import {decodeIdentity} from './decode.mjs';
const C=fs.constants;
function need(ok){if(!ok)throw new TypeError('invalid cache context or record');}
function snapshot(expected){
 need(expected && expected.identity instanceof Uint8Array && !(expected.identity.buffer instanceof SharedArrayBuffer) && expected.identity.byteLength<=MAX_IDENTITY);
 const e={identity:Buffer.from(expected.identity)};decodeIdentity(e.identity);
 for(const k of ['compiler','target','inputs','artifact']){const v=expected[k];need(typeof v==='string'&&/^[0-9a-f]{64}$/.test(v));e[k]=v;}
 return e;
}
function location(root,e){
 const h=createHash('sha256').update('ATTO-CACHE-PATH-V1\0');
 for(const k of ['compiler','target','inputs','artifact'])h.update(Buffer.from(e[k],'hex'));
 h.update(e.identity);
 return path.join(root,h.digest('hex')+'.record');
}
export function recordPath(root,expected){return location(root,snapshot(expected));}
// Hooks are trusted test instrumentation. Never use untrusted hooks or context objects.
export function publish(root,input,expected,hook=()=>{}){
 const e=snapshot(expected);
 need(input instanceof Uint8Array && !(input.buffer instanceof SharedArrayBuffer) && input.byteLength<=MAX_RECORD);
 const record=Buffer.from(input);admitCacheRecord(record,e);
 const final=location(root,e),tmp=path.join(root,'.stage-'+randomBytes(16).toString('hex'));
 let fd,dir,created=false;
 try{
  dir=fs.openSync(root,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);
  fd=fs.openSync(tmp,C.O_WRONLY|C.O_CREAT|C.O_EXCL|C.O_NOFOLLOW,0o600);created=true;
  hook('created');
  const split=Math.floor(record.length/2);
  function write(start,end){while(start<end){const n=fs.writeSync(fd,record,start,end-start);if(n<=0)throw Error('short write');start+=n;}}
  write(0,split);hook('partial');write(split,record.length);hook('written');
  fs.fsyncSync(fd);hook('file-synced');fs.closeSync(fd);fd=undefined;
  fs.renameSync(tmp,final);created=false;hook('renamed');
  fs.fsyncSync(dir);hook('directory-synced');
  return final;
 }finally{
  if(fd!==undefined)fs.closeSync(fd);
  try{if(created)fs.unlinkSync(tmp);}finally{if(dir!==undefined)fs.closeSync(dir);}
 }
}
// Fail closed for a missing, malformed or inaccessible record. No implicit repair.
export function load(root,expected){
 const e=snapshot(expected);let fd;
 try{
  fd=fs.openSync(location(root,e),C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
  const st=fs.fstatSync(fd);if(!st.isFile()||st.size<1||st.size>MAX_RECORD)return null;
  const b=Buffer.alloc(st.size);let p=0;
  while(p<b.length){const n=fs.readSync(fd,b,p,b.length-p,null);if(!n)return null;p+=n;}
  if(fs.readSync(fd,Buffer.alloc(1),0,1,null)!==0)return null;
  return admitCacheRecord(b,e);
 }catch(e){if(e instanceof TypeError||typeof e.code==='string')return null;throw e;}
 finally{if(fd!==undefined)fs.closeSync(fd);}
}
// Orphans are never visible to load. Only remove them offline with all writers stopped.
export function cleanupOffline(root){let n=0;for(const name of fs.readdirSync(root))if(/^\.stage-[0-9a-f]{32}$/.test(name)){fs.unlinkSync(path.join(root,name));n++;}return n;}
