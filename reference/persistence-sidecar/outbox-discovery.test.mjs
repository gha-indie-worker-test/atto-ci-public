import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {DeliveryProjection} from './delivery-projection.mjs';
const base={tenantId:'t',actor:'a',stateName:'main',epoch:1};
const m={...base,opId:'one',ordinal:0,owner:'w',ttlMs:10};
function fixture(fn){
  const db=new DatabaseSync(':memory:');let now=100;
  db.exec("CREATE TABLE fences(tenant TEXT,actor TEXT,epoch INTEGER); INSERT INTO fences VALUES('t','a',1); CREATE TABLE heads(tenant TEXT,actor TEXT,state_name TEXT,version INTEGER); INSERT INTO heads VALUES('t','a','main',3); CREATE TABLE command_commits(tenant TEXT,actor TEXT,state_name TEXT,op_id TEXT,last_version INTEGER); INSERT INTO command_commits VALUES('t','a','main','one',1),('t','a','main','two',2),('t','a','main','three',3),('t','b','main','foreign',1)");
  const prove=x=>({one:{firstVersion:1,version:1,messages:[Buffer.from('send')]},two:{firstVersion:2,version:2,messages:[]},three:{firstVersion:3,version:3,messages:[Buffer.from('third')]},four:{firstVersion:4,version:4,messages:[Buffer.from('fourth')]}}[x.opId]??null);
  const api=new DeliveryProjection({db,tenantId:'t',prove,clock:()=>now});
  try{fn(api,db,n=>{now=n})}finally{db.close()}
}
test('bounded discovery advances even across commands with zero messages',()=>fixture(api=>{
  const a=api.discover({...base,limit:1});assert.equal(a.done,false);assert.deepEqual(a.messages,[{opId:'one',ordinal:0,version:1}]);
  const b=api.discover({...base,limit:1,throughVersion:a.throughVersion,afterVersion:a.afterVersion});assert.equal(b.done,false);assert.deepEqual(b.messages,[]);assert.equal(b.afterVersion,2);
  const c=api.discover({...base,limit:1,throughVersion:a.throughVersion,afterVersion:b.afterVersion});assert.equal(c.done,true);assert.equal(c.messages[0].opId,'three');
}));
test('busy and acknowledged messages are excluded; expired lease becomes discoverable',()=>fixture((api,db,now)=>{
  api.claim(m);assert.equal(api.discover(base).messages.some(x=>x.opId==='one'),false);now(110);assert.equal(api.discover(base).messages.some(x=>x.opId==='one'),true);
  const claim=api.claim(m);api.complete({...m,generation:claim.generation});assert.equal(api.discover(base).messages.some(x=>x.opId==='one'),false);
}));
test('high-water mark fixes a scan despite later commits',()=>fixture((api,db)=>{
  const a=api.discover({...base,limit:1});db.exec("UPDATE heads SET version=4; INSERT INTO command_commits VALUES('t','a','main','four',4)");
  const b=api.discover({...base,throughVersion:a.throughVersion,afterVersion:a.afterVersion});assert.equal(b.done,true);assert.equal(b.messages.some(x=>x.opId==='four'),false);assert.equal(api.discover(base).messages.some(x=>x.opId==='four'),true);
}));
test('bad cursors, unverified proof, duplicated command boundaries and stale epoch reject',()=>fixture((api,db)=>{
  assert.throws(()=>api.discover({...base,limit:17}),/INVALID_DISCOVERY_CURSOR/);assert.throws(()=>api.discover({...base,throughVersion:4}),/INVALID_DISCOVERY_CURSOR/);
  assert.throws(()=>api.discover({...base,epoch:2}),/STALE_EPOCH/);
  db.exec("INSERT INTO command_commits VALUES('t','a','main','bad',1)");assert.throws(()=>api.discover({...base,limit:1}),/CORRUPT_DISCOVERY_ORDER/);
  db.exec("DELETE FROM command_commits WHERE op_id='bad'; UPDATE command_commits SET op_id='bad' WHERE op_id='three'");assert.throws(()=>api.discover(base),/UNVERIFIED_COMMAND/);
}));
