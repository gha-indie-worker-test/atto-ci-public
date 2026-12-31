import {DatabaseSync} from 'node:sqlite';import {generateKeyPairSync} from 'node:crypto';import {join} from 'node:path';import {AnchoredInbox} from './anchored-inbox.mjs';import {RollbackAnchorStore} from './rollback-anchor.mjs';
const [dir,phase]=process.argv.slice(2),db=new DatabaseSync(join(dir,'inbox.db'));db.exec('PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL');const anchor=new RollbackAnchorStore(join(dir,'anchor.db'));
const stop=()=>{process.kill(process.pid,'SIGKILL');throw Error('SIGKILL returned')};
const proxy={read:s=>anchor.read(s),verifyHistory:(...a)=>anchor.verifyHistory(...a),advance:(...a)=>{if(phase==='before-anchor')stop();const result=anchor.advance(...a);if(phase==='after-anchor')stop();return result;}};
new AnchoredInbox({db,anchor:proxy,tenantId:'t',consumerId:'c',reducerId:'sum-v1',initialState:Buffer.from('0'),reduce:(s,p)=>Buffer.from(String(Number(s)+Number(p))),privateKey:generateKeyPairSync('ed25519').privateKey}).accept({tenantId:'t',actor:'a',stateName:'main',opId:'a',ordinal:0,consumerId:'c',payload:Buffer.from('3')});
throw Error('crash hook not reached');
