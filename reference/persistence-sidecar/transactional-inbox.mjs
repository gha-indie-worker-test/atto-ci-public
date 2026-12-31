// Host-only reference. Transport and source identity must be authenticated externally.
import {createHash} from 'node:crypto';
const fail = code => { throw new Error(code); };
const uint = n => Number.isSafeInteger(n) && n >= 0;
const id = s => typeof s === 'string' && s.length > 0 && s === s.normalize('NFC') && Buffer.byteLength(s) <= 128 && !/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(s);
const hash = parts => createHash('sha256').update(JSON.stringify(parts),'utf8').digest('hex');
const bounded = b => Buffer.isBuffer(b) && b.length <= 1048576;
export function envelope(x) {
  if (!x || ![x.tenantId,x.actor,x.stateName,x.opId,x.consumerId].every(id) || !uint(x.ordinal) || x.ordinal >= 256 || !bounded(x.payload)) fail('INVALID_ENVELOPE');
  const key = [x.tenantId,x.actor,x.stateName,x.opId,x.ordinal,x.consumerId];
  const payload=Buffer.from(x.payload);
  return {key,payload,digest:hash(['atto.delivery.message.v1',key,payload.toString('base64')])};
}
export class TransactionalInbox {
  #db; #tenant; #consumer; #reduce; #initial;
  constructor({db,tenantId,consumerId,initialState,reduce}) {
    if(!db || !id(tenantId) || !id(consumerId) || !bounded(initialState) || typeof reduce !== 'function')fail('INVALID_INBOX_CONFIG');
    this.#db=db;this.#tenant=tenantId;this.#consumer=consumerId;this.#reduce=reduce;this.#initial=Buffer.from(initialState);
    db.exec(`CREATE TABLE IF NOT EXISTS inbox_receipts_v1(tenant TEXT NOT NULL,actor TEXT NOT NULL,state_name TEXT NOT NULL,op_id TEXT NOT NULL,ordinal INTEGER NOT NULL,consumer TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(tenant,actor,state_name,op_id,ordinal,consumer));
    CREATE INDEX IF NOT EXISTS inbox_receipts_consumer_v1 ON inbox_receipts_v1(tenant,consumer);
    CREATE TABLE IF NOT EXISTS inbox_state_v1(tenant TEXT NOT NULL,consumer TEXT NOT NULL,state BLOB NOT NULL,revision INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(tenant,consumer));
    CREATE TRIGGER IF NOT EXISTS inbox_state_no_delete BEFORE DELETE ON inbox_state_v1 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_INBOX_STATE'); END;
    CREATE TRIGGER IF NOT EXISTS inbox_receipt_immutable_update BEFORE UPDATE ON inbox_receipts_v1 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_INBOX_RECEIPT'); END;
    CREATE TRIGGER IF NOT EXISTS inbox_receipt_immutable_delete BEFORE DELETE ON inbox_receipts_v1 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_INBOX_RECEIPT'); END;`);
  }
  #read() {
    const row=this.#db.prepare('SELECT revision,length(state) n,substr(state,1,1048577) state,digest FROM inbox_state_v1 WHERE tenant=? AND consumer=?').get(this.#tenant,this.#consumer);
    if(!row){
      if(this.#db.prepare('SELECT 1 FROM inbox_receipts_v1 WHERE tenant=? AND consumer=? LIMIT 1').get(this.#tenant,this.#consumer))fail('CORRUPT_INBOX_STATE');
      return {revision:0,state:Buffer.from(this.#initial)};
    }
    if(!uint(row.revision)||row.revision<1||!uint(row.n)||row.n>1048576||!(row.state instanceof Uint8Array)||row.state.length!==row.n)fail('CORRUPT_INBOX_STATE');
    const state=Buffer.from(row.state);
    if(row.digest!==this.#stateDigest(row.revision,state))fail('CORRUPT_INBOX_STATE');
    return {revision:row.revision,state};
  }
  #stateDigest(revision,state){return hash(['atto.inbox.state.v1',this.#tenant,this.#consumer,revision,state.toString('base64')]);}
  readState(){return this.#read();}
  accept(x) {
    const {key,payload,digest}=envelope(x);
    if(x.tenantId!==this.#tenant||x.consumerId!==this.#consumer)fail('WRONG_INBOX_SCOPE');
    const db=this.#db;db.exec('BEGIN IMMEDIATE');
    try {
      const prior=db.prepare('SELECT digest FROM inbox_receipts_v1 WHERE tenant=? AND actor=? AND state_name=? AND op_id=? AND ordinal=? AND consumer=?').get(...key);
      const old=this.#read();
      if(prior){if(prior.digest!==digest)fail('MESSAGE_ID_CONFLICT');if(old.revision<1)fail('CORRUPT_INBOX_STATE');db.exec('COMMIT');return {status:'committed',key,digest,duplicate:true};}
      if(old.revision===Number.MAX_SAFE_INTEGER)fail('INBOX_REVISION_EXHAUSTED');
      // Trusted pure synchronous reducer; only its returned bytes are committed.
      const next=this.#reduce(Buffer.from(old.state),Buffer.from(payload));
      if(!bounded(next))fail('INVALID_INBOX_REDUCER_RESULT');
      const revision=old.revision+1;
      db.prepare('INSERT INTO inbox_state_v1 VALUES(?,?,?,?,?) ON CONFLICT(tenant,consumer) DO UPDATE SET state=excluded.state,revision=excluded.revision,digest=excluded.digest').run(this.#tenant,this.#consumer,next,revision,this.#stateDigest(revision,next));
      db.prepare('INSERT INTO inbox_receipts_v1 VALUES(?,?,?,?,?,?,?)').run(...key,digest);
      db.exec('COMMIT');return {status:'committed',key,digest,duplicate:false};
    }catch(e){try{db.exec('ROLLBACK')}catch{}throw e;}
  }
}
