// Trusted host-only helpers. Call inside the provider's SQLite transaction.
import {createHash} from 'node:crypto';
const fail=code=>{throw new Error(code)};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const hash=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
export const genesis=scope=>hash(['atto.event.chain.v1',...scope]);
export function link(head,event){
  if(!hex(head)||!uint(event.version)||event.version<1||!uint(event.schemaVersion)||event.schemaVersion<1||typeof event.opId!=='string'||!event.opId||Buffer.byteLength(event.opId)>128||!Buffer.isBuffer(event.payload)||event.payload.length>1048576)fail('INVALID_CHAIN_EVENT');
  return hash(['atto.event.link.v1',head,event.version,event.schemaVersion,event.opId,event.payload.toString('base64')]);
}
export class JournalChain {
  constructor(db){
    this.db=db;
    db.exec('CREATE TABLE IF NOT EXISTS event_chain_v1(tenant TEXT NOT NULL,actor TEXT NOT NULL,state_name TEXT NOT NULL,version INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(tenant,actor,state_name))');
    this.read=db.prepare('SELECT version,digest FROM event_chain_v1 WHERE tenant=? AND actor=? AND state_name=?');
    this.write=db.prepare('INSERT INTO event_chain_v1 VALUES(?,?,?,?,?) ON CONFLICT(tenant,actor,state_name) DO UPDATE SET version=excluded.version,digest=excluded.digest');
    this.remove=db.prepare('DELETE FROM event_chain_v1 WHERE tenant=? AND actor=? AND state_name=?');
  }
  head(scope,version){
    if(!uint(version))fail('INVALID_CHAIN_VERSION');
    const row=this.read.get(...scope);
    if(!row){if(version!==0)fail('CHAIN_MIGRATION_REQUIRED');return {version:0,head:genesis(scope)}}
    if(row.version!==version||!hex(row.digest))fail('CORRUPT_CHAIN_HEAD');
    return {version,head:row.digest};
  }
  append(scope,expected,events){
    let {version,head}=this.head(scope,expected);
    for(const e of events){if(e.version!==version+1)fail('CHAIN_GAP');head=link(head,e);version=e.version;}
    if(version===expected)fail('EMPTY_CHAIN_APPEND');
    this.write.run(...scope,version,head);return {version,head};
  }
  invalidate(scope){this.remove.run(...scope)}
  verify(scope,actual){
    const old=this.head(scope,actual.version);
    if(old.head!==actual.head)fail('CHAIN_REPLAY_MISMATCH');
    return old;
  }
}
