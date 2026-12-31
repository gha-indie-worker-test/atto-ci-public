import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {DeliveryProjection} from './delivery-projection.mjs';
import {TransactionalInbox} from './transactional-inbox.mjs';
import {dispatchPage} from './outbox-dispatch.mjs';
import {generateKeyPairSync} from 'node:crypto';
import {signReceipt} from './receipt-auth.mjs';
const scope={tenantId:'t',actor:'a',stateName:'main',epoch:1};
const m={...scope,opId:'one',ordinal:0,consumerId:'sink',payload:Buffer.from('5')};
const reducer=(s,p)=>Buffer.from(String(Number(s)+Number(p)));
const opts={tenantId:'t',consumerId:'sink',initialState:Buffer.from('0'),reduce:reducer};
async function fixture(fn){
 const dir=mkdtempSync(join(tmpdir(),'atto-dispatch-')),source=join(dir,'source.db'),sink=join(dir,'sink.db'),connections=[];let now=100;
 const open=path=>{const db=new DatabaseSync(path);connections.push(db);db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');return db;};
 const db=open(source);db.exec("CREATE TABLE fences(tenant TEXT,actor TEXT,epoch INTEGER); INSERT INTO fences VALUES('t','a',1); CREATE TABLE heads(tenant TEXT,actor TEXT,state_name TEXT,version INTEGER); INSERT INTO heads VALUES('t','a','main',1); CREATE TABLE command_commits(tenant TEXT,actor TEXT,state_name TEXT,op_id TEXT,last_version INTEGER); INSERT INTO command_commits VALUES('t','a','main','one',1)");
 const provider=new DeliveryProjection({db,tenantId:'t',clock:()=>now,prove:x=>x.opId==='one'?{firstVersion:1,version:1,messages:[Buffer.from('5')]}:null});
 const sinkDb=open(sink),inbox=new TransactionalInbox({db:sinkDb,...opts});
 const keys=generateKeyPairSync('ed25519');
 const dispatch=(send,extra={})=>dispatchPage({provider,scope,consumerId:'sink',owner:'worker',ttlMs:10,consumerPublicKey:keys.publicKey,send:async x=>{const r=await send(x);return r?.status==='committed'&&r.digest?.length===64?signReceipt(keys.privateKey,r):r},...extra});
 try{await fn({provider,db,sinkDb,inbox,sink,open,dispatch,keys,now:n=>{now=n}})}finally{for(const c of connections)try{c.close()}catch{}rmSync(dir,{recursive:true,force:true})}
}
test('lost ACK after consumer COMMIT is retried once without a second effect',()=>fixture(async({inbox,dispatch,now,open,sink})=>{
 let a=await dispatch(x=>{inbox.accept(x);throw Error('lost reply')});assert.equal(a.results[0].status,'outcome_unknown');assert.equal(inbox.readState().revision,1);
 now(109);assert.deepEqual((await dispatch(x=>inbox.accept(x))).results,[]);
 now(110);const reopened=new TransactionalInbox({db:open(sink),...opts});a=await dispatch(x=>reopened.accept(x));assert.equal(a.results[0].status,'acknowledged');assert.equal(a.results[0].duplicate,true);assert.equal(reopened.readState().state.toString(),'5');assert.equal(reopened.readState().revision,1);assert.deepEqual((await dispatch(x=>inbox.accept(x))).results,[]);
}));
test('receipt and effect rollback together when receipt write fails',()=>fixture(async({inbox,sinkDb,dispatch,now})=>{
 sinkDb.exec("CREATE TRIGGER deny_receipt BEFORE INSERT ON inbox_receipts_v1 BEGIN SELECT RAISE(ABORT,'injected'); END");
 assert.equal((await dispatch(x=>inbox.accept(x))).results[0].status,'outcome_unknown');assert.equal(inbox.readState().revision,0);assert.equal(sinkDb.prepare('SELECT count(*) n FROM inbox_receipts_v1').get().n,0);sinkDb.exec('DROP TRIGGER deny_receipt');now(110);assert.equal((await dispatch(x=>inbox.accept(x))).results[0].status,'acknowledged');assert.equal(inbox.readState().revision,1);
}));
test('changed retry, cross-tenant and consumer substitution rejected',()=>fixture(async({inbox,dispatch,now})=>{
 inbox.accept(m);assert.throws(()=>inbox.accept({...m,payload:Buffer.from('6')}),/MESSAGE_ID_CONFLICT/);assert.throws(()=>inbox.accept({...m,tenantId:'other'}),/WRONG_INBOX_SCOPE/);assert.throws(()=>inbox.accept({...m,consumerId:'other'}),/WRONG_INBOX_SCOPE/);
 await dispatch(()=>{throw Error('lost')});now(110);await assert.rejects(dispatch(x=>inbox.accept(x),{consumerId:'other'}),/DELIVERY_ROUTE_CONFLICT/);assert.equal(inbox.readState().revision,1);
}));
test('unverified receipt cannot acknowledge; late completion remains retryable',()=>fixture(async({inbox,dispatch,now})=>{
 assert.equal((await dispatch(()=>({status:'committed',key:[],digest:'bad'}))).results[0].status,'unverified_receipt');now(110);
 assert.equal((await dispatch(x=>{const r=inbox.accept(x);now(120);return r})).results[0].status,'expired');assert.equal((await dispatch(x=>inbox.accept(x))).results[0].duplicate,true);assert.equal(inbox.readState().revision,1);
}));
test('epoch takeover after consumer commit rejects old completion and dedupes later retry',()=>fixture(async({inbox,dispatch,now,db})=>{
 await assert.rejects(dispatch(x=>{const r=inbox.accept(x);db.exec("UPDATE fences SET epoch=2");return r}),/STALE_EPOCH/);now(110);
 assert.equal((await dispatch(x=>inbox.accept(x),{scope:{...scope,epoch:2}})).results[0].duplicate,true);assert.equal(inbox.readState().revision,1);
}));
test('SIGKILL immediately after consumer commit leaves effect recoverable and deduped',()=>fixture(async({inbox,dispatch,now,sink})=>{
 const code=`import {DatabaseSync} from 'node:sqlite';import {TransactionalInbox} from ${JSON.stringify(new URL('./transactional-inbox.mjs',import.meta.url).href)};const db=new DatabaseSync(${JSON.stringify(sink)});db.exec('PRAGMA synchronous=FULL');const inbox=new TransactionalInbox({db,tenantId:'t',consumerId:'sink',initialState:Buffer.from('0'),reduce:(s,p)=>Buffer.from(String(Number(s)+Number(p)))});inbox.accept({...${JSON.stringify(scope)},opId:'one',ordinal:0,consumerId:'sink',payload:Buffer.from('5')});process.kill(process.pid,'SIGKILL');`;
 const a=await dispatch(()=>{const r=spawnSync(process.execPath,['--input-type=module','-e',code],{timeout:10000});assert.equal(r.signal,'SIGKILL',String(r.stderr));throw Error('worker lost')});assert.equal(a.results[0].status,'outcome_unknown');assert.equal(inbox.readState().revision,1);now(110);assert.equal((await dispatch(x=>inbox.accept(x))).results[0].duplicate,true);assert.equal(inbox.readState().state.toString(),'5');
}));
test('corrupted or missing consumer state fails closed',()=>fixture(async({inbox,sinkDb})=>{
 inbox.accept(m);sinkDb.exec("UPDATE inbox_state_v1 SET state=X'39'");assert.throws(()=>inbox.accept(m),/CORRUPT_INBOX_STATE/);sinkDb.exec('DROP TRIGGER inbox_state_no_delete; DELETE FROM inbox_state_v1');assert.throws(()=>inbox.accept({...m,opId:'new'}),/CORRUPT_INBOX_STATE/);
}));
test('async reducer rejected before committing a receipt',()=>fixture(async({sinkDb})=>{
 const a=new TransactionalInbox({db:sinkDb,...opts,reduce:async()=>Buffer.from('99')});assert.throws(()=>a.accept(m),/INVALID_INBOX_REDUCER_RESULT/);assert.equal(a.readState().revision,0);assert.equal(sinkDb.prepare('SELECT count(*) n FROM inbox_receipts_v1').get().n,0);
}));

test('matching unsigned or wrong-key receipt cannot authorize ACK',()=>fixture(async({inbox,dispatch,keys,now})=>{
 const other=generateKeyPairSync('ed25519');
 let r=await dispatch(()=>null,{send:x=>inbox.accept(x)});assert.equal(r.results[0].status,'unverified_receipt');now(110);
 r=await dispatch(()=>null,{send:x=>signReceipt(other.privateKey,inbox.accept(x))});assert.equal(r.results[0].status,'unverified_receipt');now(120);
 r=await dispatch(()=>null,{send:x=>{const signed=signReceipt(keys.privateKey,inbox.accept(x));return {...signed,duplicate:!signed.duplicate}}});assert.equal(r.results[0].status,'unverified_receipt');now(130);
 assert.equal((await dispatch(x=>inbox.accept(x))).results[0].status,'acknowledged');assert.equal(inbox.readState().revision,1);
}));
