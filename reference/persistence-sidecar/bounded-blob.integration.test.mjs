import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {BatchPersistenceSidecar} from './sidecar.mjs';
test('empty event, result and outbox BLOBs round trip without accepting text',()=>{
 const dir=mkdtempSync(join(tmpdir(),'atto-blob-'));let db;
 const scope={tenantId:'t',actor:'a',stateName:'main',epoch:1},empty=Buffer.alloc(0),cmd={...scope,opId:'one',expectedVersion:0,commandBytes:Buffer.from('one'),events:[empty],outboxMessages:[empty],resultBytes:empty};
 try{db=new BatchPersistenceSidecar({path:join(dir,'db'),tenantId:'t'});db.grantEpoch(scope);db.enqueueCommand(cmd);assert.equal(db.flush()[0].status,'committed');assert.equal(db.verifyCommand(cmd).resultBytes.length,0);assert.equal(db.loadFenced(scope).events[0].payload.length,0);assert.equal(db.readCommandOutbox(cmd)[0].payload.length,0);db.db.exec("UPDATE command_outbox SET payload=''");assert.throws(()=>db.verifyCommand(cmd),/CORRUPT_COMMAND_OUTBOX/)}finally{try{db?.close()}catch{}rmSync(dir,{recursive:true,force:true})}
});
