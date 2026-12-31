import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BatchPersistenceSidecar} from './sidecar.mjs';
test('incremental head, archive and discovery share committed command boundaries',()=>{
  const dir=mkdtempSync(join(tmpdir(),'atto-chain-')),path=join(dir,'db');
  const b=x=>Buffer.from(String(x)),base={tenantId:'t',actor:'a',stateName:'main',epoch:1};
  const replay={initial:b(0),schemaVersion:1,reduce:(s,e)=>b(Number(s)+Number(e))};
  let db;
  try{
    db=new BatchPersistenceSidecar({path,tenantId:'t',deliveryClock:()=>100});db.grantEpoch(base);
    const command={...base,opId:'one',expectedVersion:0,commandBytes:b('one'),events:[b(3),b(5)],outboxMessages:[b('send')]};
    db.enqueueCommand(command);
    assert.equal(db.discoverOutbox(base).messages.length,0);
    db.db.exec("CREATE TRIGGER deny_chain BEFORE INSERT ON event_chain_v1 BEGIN SELECT RAISE(ABORT,'injected'); END");
    assert.throws(()=>db.flush(),/OUTCOME_UNKNOWN/);
    for(const table of ['events','heads','command_commits','command_outbox','event_chain_v1'])assert.equal(db.db.prepare('SELECT count(*) n FROM '+table).get().n,0);
    db.db.exec('DROP TRIGGER deny_chain');assert.equal(db.flush()[0].status,'committed');
    const anchor=db.auditReplay({...base,replay});
    assert.equal(db.db.prepare('SELECT digest FROM event_chain_v1').get().digest,anchor.head);
    assert.equal(db.checkpointAndCompact({...base,expectedVersion:2,payload:b(8),replay}).prunedEvents,2);
    assert.equal(db.auditReplay({...base,replay}).head,anchor.head);
    db.close();db=new BatchPersistenceSidecar({path,tenantId:'t',deliveryClock:()=>100});db.grantEpoch({...base,epoch:2});
    assert.deepEqual(db.discoverOutbox({...base,epoch:2}).messages,[{opId:'one',ordinal:0,version:2}]);
    db.db.prepare('UPDATE event_chain_v1 SET digest=?').run('0'.repeat(64));
    assert.throws(()=>db.auditReplay({...base,epoch:2,replay}),/CHAIN_REPLAY_MISMATCH/);
  }finally{try{db?.close()}catch{}rmSync(dir,{recursive:true,force:true})}
});
