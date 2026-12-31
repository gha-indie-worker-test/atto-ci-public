import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {generateKeyPairSync,createHash,sign} from 'node:crypto';import {BatchPersistenceSidecar} from './sidecar.mjs';import {dispatchPinnedPage} from './pinned-dispatch.mjs';
test('real sidecar route binding and signed delivery across lost reply, fence and reopen',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'atto-route-')),path=join(dir,'db'),scope={tenantId:'t',actor:'a',stateName:'main',epoch:1},keys=generateKeyPairSync('ed25519');let now=100,db;
  const dispatch=(send,epoch=1)=>dispatchPinnedPage({provider:db,scope:{...scope,epoch},consumerId:'sink',owner:'worker',ttlMs:10,publicKey:keys.publicKey,send});
  try{
    db=new BatchPersistenceSidecar({path,tenantId:'t',deliveryClock:()=>now});db.grantEpoch(scope);
    db.enqueueCommand({...scope,opId:'one',expectedVersion:0,commandBytes:Buffer.from('one'),events:[Buffer.from('1')],outboxMessages:[Buffer.from('5')]});
    assert.equal(db.flush()[0].status,'committed');
    assert.equal((await dispatch(()=>{throw Error('lost')})).results[0].status,'outcome_unknown');
    db.close();db=new BatchPersistenceSidecar({path,tenantId:'t',deliveryClock:()=>now});db.grantEpoch({...scope,epoch:2});now=110;
    assert.throws(()=>db.bindDeliveryConsumer({...scope,epoch:2,consumerId:'other'}),/DELIVERY_ROUTE_CONFLICT/);
    assert.throws(()=>db.claimDelivery({...scope,epoch:2,opId:'one',ordinal:0,owner:'worker',ttlMs:10}),/DELIVERY_ROUTE_CONFLICT/);
    const r=await dispatch(x=>{const key=[x.tenantId,x.actor,x.stateName,x.opId,x.ordinal,x.consumerId],digest=createHash('sha256').update(JSON.stringify(['atto.delivery.message.v1',key,x.payload.toString('base64')])).digest('hex');return {status:'committed',key,digest,duplicate:true,signature:sign(null,Buffer.from(JSON.stringify(['atto.delivery.receipt.v1',key,digest,true])),keys.privateKey).toString('base64')}},2);
    assert.equal(r.results[0].status,'acknowledged');assert.deepEqual((await dispatch(()=>{throw Error('unexpected send')},2)).results,[]);
  }finally{try{db?.close()}catch{}rmSync(dir,{recursive:true,force:true})}
});
