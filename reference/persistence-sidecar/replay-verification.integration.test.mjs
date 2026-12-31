import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BatchPersistenceSidecar} from './sidecar.mjs';
test('full replay rejects forged checkpoint before pruning and detects changed checkpoint on activation',()=>{
  const dir=mkdtempSync(join(tmpdir(),'atto-replay-')),path=join(dir,'db');
  let db;
  const base={tenantId:'t',actor:'a',stateName:'main',epoch:1};
  const b=x=>Buffer.from(String(x));
  const replay={initial:b(0),schemaVersion:1,reduce:(s,e)=>b(Number(s)+Number(e))};
  try{
    db=new BatchPersistenceSidecar({path,tenantId:'t'});db.grantEpoch(base);
    db.enqueueCommand({...base,opId:'a',expectedVersion:0,commandBytes:b('a'),events:[b(3),b(5)]});db.flush();
    const anchor=db.auditReplay({...base,replay});
    assert.equal(anchor.state.toString(),'8');
    assert.throws(()=>db.checkpointAndCompact({...base,expectedVersion:2,payload:b(9),replay}),/CHECKPOINT_REPLAY_MISMATCH/);
    assert.equal(db.db.prepare('SELECT count(*) n FROM events').get().n,2);
    assert.equal(db.checkpointAndCompact({...base,expectedVersion:2,payload:b(8),replay}).prunedEvents,2);
    db.close();db=new BatchPersistenceSidecar({path,tenantId:'t'});db.grantEpoch({...base,epoch:2});
    assert.equal(db.auditReplay({...base,epoch:2,replay:{...replay,anchor}}).head,anchor.head);
    assert.throws(()=>db.loadFenced({...base,epoch:2,replay:{...replay,reduce:()=>b(9)}}),/CHECKPOINT_REPLAY_MISMATCH/);
    assert.throws(()=>db.auditReplay({...base,epoch:2,replay:{...replay,anchor:{version:1,head:anchor.head}}}),/ANCHOR_MISMATCH/);
  }finally{try{db?.close()}catch{}rmSync(dir,{recursive:true,force:true})}
});
