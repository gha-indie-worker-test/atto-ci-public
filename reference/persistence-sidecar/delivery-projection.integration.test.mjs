import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BatchPersistenceSidecar} from './sidecar.mjs';
test('journal proof gates delivery and projection across restart, corruption and takeover',()=>{
  const dir=mkdtempSync(join(tmpdir(),'atto-integrated-delivery-')),path=join(dir,'db');
  let now=100,db;
  const base={tenantId:'t',actor:'a',stateName:'main',epoch:1};
  const cmd={...base,opId:'one',expectedVersion:0,commandBytes:Buffer.from('one'),events:[Buffer.from('1'),Buffer.from('2')],resultBytes:Buffer.from('3'),outboxMessages:[Buffer.from('notify')]};
  const lease={...base,opId:'one',ordinal:0,owner:'worker',ttlMs:10};
  const projection={...base,projection:'sum',opId:'one',expectedVersion:0,state:Buffer.from('3')};
  try{
    db=new BatchPersistenceSidecar({path,tenantId:'t',deliveryClock:()=>now});
    db.grantEpoch(base);db.enqueueCommand(cmd);
    assert.throws(()=>db.claimDelivery(lease),/UNVERIFIED_COMMAND/);
    assert.throws(()=>db.advanceProjection(projection),/UNVERIFIED_COMMAND/);
    assert.equal(db.flush()[0].status,'committed');
    assert.equal(db.claimDelivery(lease).generation,1);
    assert.equal(db.advanceProjection(projection).version,2);
    db.close();db=new BatchPersistenceSidecar({path,tenantId:'t',deliveryClock:()=>now});
    db.grantEpoch({...base,epoch:2});
    assert.throws(()=>db.completeDelivery({...lease,generation:1}),/STALE_EPOCH/);
    assert.equal(db.claimDelivery({...lease,epoch:2}).status,'busy');
    now=110;const c=db.claimDelivery({...lease,epoch:2});assert.equal(c.generation,2);
    assert.equal(db.readProjection({...projection,epoch:2}).state.toString(),'3');
    db.db.exec('DELETE FROM command_outbox');
    assert.throws(()=>db.completeDelivery({...lease,epoch:2,generation:2}),/CORRUPT_COMMAND_OUTBOX/);
    assert.throws(()=>db.readProjection({...projection,epoch:2}),/CORRUPT_COMMAND_OUTBOX/);
  }finally{try{db?.close()}catch{}rmSync(dir,{recursive:true,force:true})}
});
