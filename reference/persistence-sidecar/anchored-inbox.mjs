// Trusted synchronous host reference. An independent anchor authority must be
// authenticated and outside the inbox's rollback domain. No external effects in reducer.
import {createHash} from 'node:crypto';
import {envelope} from './transactional-inbox.mjs';
import {genesis,link} from './journal-chain.mjs';
import {signReceipt} from './receipt-auth.mjs';
const fail=c=>{throw Error(c)};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const id=s=>typeof s==='string'&&s.length>0&&s===s.normalize('NFC')&&Buffer.byteLength(s)<=128&&!/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(s);
const bounded=b=>Buffer.isBuffer(b)&&b.length<=65536;
const maxRows=10000,maxBytes=16*1024*1024;
export function inboxAnchorScope(tenant,consumer,reducerId,initial){
  if(![tenant,consumer,reducerId].every(id)||!bounded(initial))fail('INVALID_INBOX_CONFIG');
  return [tenant,consumer,hash(['atto.inbox.config.v2',reducerId,initial.toString('base64')])];
}
export class AnchoredInbox {
  #db;#anchor;#scope;#initial;#reduce;#sign;
  constructor({db,anchor,tenantId,consumerId,reducerId,initialState,reduce,privateKey,receiptSigner}){
    if(!db||!anchor||typeof reduce!=='function'||(typeof receiptSigner!=='function'&&(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')))fail('INVALID_INBOX_CONFIG');
    this.#scope=inboxAnchorScope(tenantId,consumerId,reducerId,initialState);
    this.#db=db;this.#anchor=anchor;this.#initial=Buffer.from(initialState);this.#reduce=reduce;this.#sign=receiptSigner??(r=>signReceipt(privateKey,r));
    // Missing anchor is never implicitly provisioned by opening the inbox.
    anchor.read(this.#scope);
    if(db.prepare("PRAGMA journal_mode").get().journal_mode!=="wal"||db.prepare("PRAGMA synchronous").get().synchronous!==2)fail("INBOX_DURABILITY_REQUIRED");
    db.exec(`CREATE TABLE IF NOT EXISTS inbox_v2_log(tenant TEXT NOT NULL,consumer TEXT NOT NULL,revision INTEGER NOT NULL,key_json TEXT NOT NULL,message_digest TEXT NOT NULL,payload BLOB NOT NULL,state_digest TEXT NOT NULL,PRIMARY KEY(tenant,consumer,revision),UNIQUE(tenant,consumer,key_json));
      CREATE TABLE IF NOT EXISTS inbox_v2_state(tenant TEXT NOT NULL,consumer TEXT NOT NULL,config TEXT NOT NULL,revision INTEGER NOT NULL,state BLOB NOT NULL,PRIMARY KEY(tenant,consumer));
      CREATE TRIGGER IF NOT EXISTS inbox_v2_log_no_delete BEFORE DELETE ON inbox_v2_log BEGIN SELECT RAISE(ABORT,'IMMUTABLE_INBOX_LOG');END;
      CREATE TRIGGER IF NOT EXISTS inbox_v2_log_no_update BEFORE UPDATE ON inbox_v2_log BEGIN SELECT RAISE(ABORT,'IMMUTABLE_INBOX_LOG');END;`);
  }
  #tx(fn){this.#db.exec('BEGIN IMMEDIATE');try{const v=fn();this.#db.exec('COMMIT');return v;}catch(e){try{this.#db.exec('ROLLBACK')}catch{}throw e;}}
  #reduceOne(state,payload){const next=this.#reduce(Buffer.from(state),Buffer.from(payload));if(!bounded(next))fail('INVALID_INBOX_REDUCER_RESULT');return Buffer.from(next)}
  #stateDigest(v,s){return hash(['atto.inbox.state.v2',this.#scope,v,s.toString('base64')]);}
  #event(v,key,digest,stateDigest){return {version:v,schemaVersion:1,opId:hash(key),payload:Buffer.from(JSON.stringify(['atto.inbox.commit.v2',key,digest,stateDigest]))};}
  #audit(){
    const [tenant,consumer,config]=this.#scope,db=this.#db;
    // Explicit migration required: cannot infer v2 history from a v1 snapshot.
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='inbox_state_v1'").get()&&db.prepare('SELECT 1 FROM inbox_state_v1 WHERE tenant=? AND consumer=?').get(tenant,consumer))fail('INBOX_MIGRATION_REQUIRED');
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='inbox_receipts_v1'").get()&&db.prepare('SELECT 1 FROM inbox_receipts_v1 WHERE tenant=? AND consumer=? LIMIT 1').get(tenant,consumer))fail('INBOX_MIGRATION_REQUIRED');
    const events=[],byKey=new Map();let state=Buffer.from(this.#initial),version=0,head=genesis(this.#scope),total=0,proofBytes=0;
    for(const r of db.prepare('SELECT revision,length(key_json) kn,substr(key_json,1,2049) key_json,message_digest,length(payload) n,typeof(payload) pt,coalesce(substr(payload,1,65537),zeroblob(0)) payload,state_digest FROM inbox_v2_log WHERE tenant=? AND consumer=? ORDER BY revision LIMIT 10001').iterate(tenant,consumer)){
      if(version>=maxRows||r.revision!==version+1||r.kn>2048||r.n>65536||r.n>maxBytes-total||r.n<0||r.pt!=='blob'||!(r.payload instanceof Uint8Array)||r.payload.length!==r.n)fail('CORRUPT_INBOX_LOG');
      let key;try{key=JSON.parse(r.key_json)}catch{fail('CORRUPT_INBOX_LOG')}
      if(!Array.isArray(key)||key.length!==6||key[0]!==tenant||key[5]!==consumer||JSON.stringify(key)!==r.key_json||byKey.has(r.key_json))fail('CORRUPT_INBOX_LOG');
      const payload=Buffer.from(r.payload),e=envelope({tenantId:key[0],actor:key[1],stateName:key[2],opId:key[3],ordinal:key[4],consumerId:key[5],payload});
      if(e.digest!==r.message_digest)fail('CORRUPT_INBOX_LOG');
      total+=payload.length;version++;state=this.#reduceOne(state,payload);
      if(this.#stateDigest(version,state)!==r.state_digest)fail('INBOX_REPLAY_MISMATCH');
      const ev=this.#event(version,key,e.digest,r.state_digest);proofBytes+=ev.payload.length;if(proofBytes>maxBytes)fail("INBOX_REPLAY_LIMIT");events.push(ev);head=link(head,ev);byKey.set(r.key_json,{digest:e.digest,revision:version});
    }
    const row=db.prepare('SELECT config,revision,length(state) n,typeof(state) st,coalesce(substr(state,1,65537),zeroblob(0)) state FROM inbox_v2_state WHERE tenant=? AND consumer=?').get(tenant,consumer);
    if((!row&&version!==0)||(row&&(row.config!==config||row.revision!==version||row.n>65536||row.st!=='blob'||!(row.state instanceof Uint8Array)||!Buffer.from(row.state).equals(state))))fail('INBOX_STATE_MISMATCH');
    const verified=this.#anchor.verifyHistory(this.#scope,events,{version,head});
    return {version,head,state,events,byKey,total,proofBytes,anchor:verified.anchor};
  }
  #publish(){return this.#tx(()=>{
    const a=this.#audit();let current=a.anchor;
    while(current.version<a.version){const batch=a.events.slice(current.version,current.version+256);let next={...current};for(const e of batch)next={version:e.version,head:link(next.head,e)};current=this.#anchor.advance(this.#scope,current,batch,next);}
    return current;
  });}
  // Local effect/log transaction commits first. No signed receipt is returned
  // until a second, serialized audit has anchored the effect. Unknown outcome
  // must retry the same stable identity. Unanchored effects are not certified.
  accept(x){
    const e=envelope(x),[tenant,consumer,config]=this.#scope;
    if(e.key[0]!==tenant||e.key[5]!==consumer)fail('WRONG_INBOX_SCOPE');
    if(!bounded(e.payload))fail('INBOX_PAYLOAD_LIMIT');
    const k=JSON.stringify(e.key);if(Buffer.byteLength(k)>2048)fail('INBOX_KEY_LIMIT');
    const result=this.#tx(()=>{
      const old=this.#audit(),prior=old.byKey.get(k);
      if(prior){if(prior.digest!==e.digest)fail('MESSAGE_ID_CONFLICT');return {revision:prior.revision,duplicate:true};}
      if(old.version>=maxRows||e.payload.length>maxBytes-old.total)fail('INBOX_REPLAY_LIMIT');
      const state=this.#reduceOne(old.state,e.payload),revision=old.version+1;
      const stateDigest=this.#stateDigest(revision,state);
      if(this.#event(revision,e.key,e.digest,stateDigest).payload.length>maxBytes-old.proofBytes)fail("INBOX_REPLAY_LIMIT");
      this.#db.prepare('INSERT INTO inbox_v2_log VALUES(?,?,?,?,?,?,?)').run(tenant,consumer,revision,k,e.digest,e.payload,stateDigest);
      this.#db.prepare('INSERT INTO inbox_v2_state VALUES(?,?,?,?,?) ON CONFLICT(tenant,consumer) DO UPDATE SET config=excluded.config,revision=excluded.revision,state=excluded.state').run(tenant,consumer,config,revision,state);
      return {revision,duplicate:false};
    });
    const anchored=this.#publish();if(anchored.version<result.revision)fail('INBOX_UNANCHORED');
    return this.#sign({status:'committed',key:e.key,digest:e.digest,duplicate:result.duplicate});
  }
  reconcile(){return this.#publish()}
  readState(){return this.#tx(()=>{const a=this.#audit();if(a.anchor.version!==a.version)fail('INBOX_UNANCHORED');return {revision:a.version,state:a.state};});}
}
