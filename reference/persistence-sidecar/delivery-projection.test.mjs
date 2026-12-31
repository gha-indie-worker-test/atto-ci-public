import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DeliveryProjection} from './delivery-projection.mjs';
const base={tenantId:'t',actor:'a',stateName:'main',epoch:1};
const msg={...base,opId:'one',ordinal:0,owner:'w',ttlMs:10};
const projection={...base,projection:'p',opId:'one',expectedVersion:0,state:Buffer.from('42')};
function fixture(fn){
  const dir=mkdtempSync(join(tmpdir(),'atto-delivery-')),path=join(dir,'db'),dbs=[];
  let time=100;
  const open=()=>{const db=new DatabaseSync(path);dbs.push(db);db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS fences(tenant TEXT,actor TEXT,epoch INTEGER,PRIMARY KEY(tenant,actor)); INSERT OR IGNORE INTO fences VALUES('t','a',1)");
    const prove=x=>x.actor==='a'&&x.stateName==='main'&&x.opId==='one'?{firstVersion:1,version:2,messages:[Buffer.from('send')]}:x.opId==='two'&&x.actor==='a'&&x.stateName==='main'?{firstVersion:3,version:3,messages:[]}:null;
    return {db,api:new DeliveryProjection({db,tenantId:'t',prove,clock:()=>time})};};
  try{fn(open,n=>{time=n})}finally{for(const db of dbs)try{db.close()}catch{}rmSync(dir,{recursive:true,force:true})}
}
test('deadline fencing survives reopen; no early reclaim or expired completion',()=>fixture((open,now)=>{
  let {api,db}=open();const a=api.claim(msg);assert.equal(a.generation,1);assert.equal(a.deadline,110);assert.equal(a.payload.toString(),'send');db.close();
  ({api,db}=open());now(109);assert.equal(api.claim({...msg,owner:'w2'}).status,'busy');now(110);assert.equal(api.complete({...msg,generation:1}).status,'expired');
  const b=api.claim({...msg,owner:'w2'});assert.equal(b.generation,2);assert.equal(api.complete({...msg,generation:1}).status,'stale_lease');assert.deepEqual(api.complete({...msg,owner:'w2',generation:2}),{status:'acknowledged',duplicate:false});assert.equal(api.complete({...msg,owner:'w2',generation:2}).duplicate,true);assert.equal(api.claim(msg).status,'acknowledged');
}));
test('epoch takeover does not allow premature lease reuse or stale ACK',()=>fixture((open,now)=>{
  const {api,db}=open();api.claim(msg);db.exec("UPDATE fences SET epoch=2 WHERE actor='a'");assert.throws(()=>api.complete({...msg,generation:1}),/STALE_EPOCH/);assert.equal(api.claim({...msg,epoch:2}).status,'busy');now(110);assert.equal(api.claim({...msg,epoch:2}).generation,2);assert.equal(api.complete({...msg,epoch:2,generation:1}).status,'stale_lease');
}));
test('clock rollback after an expired observation fails closed',()=>fixture((open,now)=>{
  const {api}=open();api.claim(msg);now(110);assert.equal(api.complete({...msg,generation:1}).status,'expired');now(109);assert.throws(()=>api.complete({...msg,generation:1}),/CLOCK_REGRESSION/);
}));
test('projection CAS commits complete command boundary and state, rejects skipped or altered replay',()=>fixture((open)=>{
  const {api}=open();assert.deepEqual(api.readProjection(projection),{version:0,opId:null,state:null});assert.equal(api.advanceProjection({...projection,opId:'two',expectedVersion:2}).status,'conflict');assert.deepEqual(api.advanceProjection(projection),{status:'committed',version:2,duplicate:false});assert.equal(api.advanceProjection(projection).duplicate,true);assert.equal(api.advanceProjection({...projection,state:Buffer.from('wrong')}).status,'conflict');const next={...projection,opId:'two',expectedVersion:2,state:Buffer.from('43')};assert.equal(api.advanceProjection(next).version,3);assert.equal(open().api.readProjection(projection).state.toString(),'43');
}));
test('projection transaction failure preserves cursor and state; corruption fails closed',()=>fixture((open)=>{
  const {api,db}=open();api.advanceProjection(projection);db.exec("CREATE TRIGGER deny_projection BEFORE UPDATE ON projection_state_v1 BEGIN SELECT RAISE(ABORT,'injected'); END");assert.throws(()=>api.advanceProjection({...projection,opId:'two',expectedVersion:2,state:Buffer.from('43')}),/injected/);assert.equal(api.readProjection(projection).version,2);db.exec('DROP TRIGGER deny_projection');db.prepare('UPDATE projection_state_v1 SET state=?').run(Buffer.from('bad'));assert.throws(()=>api.readProjection(projection),/CORRUPT_PROJECTION/);
}));
test('separate connections serialize competing projection and lease operations',()=>fixture((open)=>{
  const a=open().api,b=open().api;assert.equal(a.claim(msg).status,'claimed');assert.equal(b.claim({...msg,owner:'other'}).status,'busy');assert.equal(a.advanceProjection(projection).status,'committed');assert.equal(b.advanceProjection({...projection,state:Buffer.from('other')}).status,'conflict');assert.throws(()=>b.claim({...msg,tenantId:'other'}),/WRONG_TENANT/);assert.throws(()=>b.claim({...msg,ordinal:1}),/INVALID_MESSAGE/);
}));
