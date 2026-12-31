// Trusted host-only reference. Separate SQLite file is not an independent
// failure domain by itself. Authenticate callers and protect the anchor store.
import { DatabaseSync } from 'node:sqlite';
import { openSync, closeSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { genesis, link } from './journal-chain.mjs';
const fail = code => { throw new Error(code); };
const uint = n => Number.isSafeInteger(n) && n >= 0;
const hex = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const id = s => typeof s === 'string' && s.length > 0 && s === s.normalize('NFC') && Buffer.byteLength(s) <= 128 && !/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(s);
function scopeOk(scope) {
  if (!Array.isArray(scope) || scope.length !== 3 || !scope.every(id)) fail('INVALID_ANCHOR_SCOPE');
}
function proofOk(p) {
  if (!p || !uint(p.version) || !hex(p.head)) fail('INVALID_ANCHOR_PROOF');
}
const same = (a,b) => a.version === b.version && a.head === b.head;
function extend(start, events, limit) {
  proofOk(start);
  let version = start.version, head = start.head, count = 0, bytes = 0;
  for (const event of events) {
    if (++count > limit || !event || !Buffer.isBuffer(event.payload) || event.payload.length > 16777216 - bytes) fail('ANCHOR_PROOF_LIMIT');
    if (version === Number.MAX_SAFE_INTEGER || event.version !== version + 1) fail('ANCHOR_GAP');
    if (!id(event.opId)) fail('INVALID_ANCHOR_EVENT');
    bytes += event.payload.length;
    head = link(head,event); version++;
  }
  return {version,head};
}
export class RollbackAnchorStore {
  #db;
  constructor(path,{create=false}={}) {
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) fail('INVALID_ANCHOR_PATH');
    if (create) closeSync(openSync(path,'wx',0o600));
    else if (!statSync(path).isFile()) fail('ANCHOR_FILE_REQUIRED');
    this.#db = new DatabaseSync(path);
    try {
      const db=this.#db;
      db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
      if(db.prepare('PRAGMA journal_mode').get().journal_mode!=='wal'||db.prepare('PRAGMA synchronous').get().synchronous!==2) fail('ANCHOR_DURABILITY_REQUIRED');
      if (create) db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE anchor_meta_v1(schema INTEGER PRIMARY KEY CHECK(schema=1));
        INSERT INTO anchor_meta_v1 VALUES(1);
        CREATE TABLE rollback_anchor_v1(tenant TEXT NOT NULL,actor TEXT NOT NULL,state_name TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>=0),digest TEXT NOT NULL CHECK(length(digest)=64),PRIMARY KEY(tenant,actor,state_name));
        CREATE TRIGGER anchor_no_delete BEFORE DELETE ON rollback_anchor_v1 BEGIN SELECT RAISE(ABORT,'ANCHOR_DELETE_DENIED'); END;
        CREATE TRIGGER anchor_monotonic BEFORE UPDATE ON rollback_anchor_v1 WHEN NEW.version<=OLD.version OR NEW.tenant<>OLD.tenant OR NEW.actor<>OLD.actor OR NEW.state_name<>OLD.state_name BEGIN SELECT RAISE(ABORT,'ANCHOR_NON_MONOTONIC'); END;
        COMMIT;`);
      if (db.prepare('SELECT schema FROM anchor_meta_v1').get()?.schema !== 1) fail('ANCHOR_SCHEMA_REQUIRED');
      // Opening an existing file never creates missing tables or scope rows.
      db.prepare('SELECT version,digest FROM rollback_anchor_v1 LIMIT 0');
    } catch(e) { this.#db.close(); throw e; }
  }
  close(){this.#db.close();}
  #tx(fn) {
    this.#db.exec('BEGIN IMMEDIATE');
    try {const r=fn();this.#db.exec('COMMIT');return r;}
    catch(e){try{this.#db.exec('ROLLBACK');}catch{}throw e;}
  }
  #read(scope) {
    const row=this.#db.prepare('SELECT version,digest FROM rollback_anchor_v1 WHERE tenant=? AND actor=? AND state_name=?').get(...scope);
    if(!row)fail('ANCHOR_NOT_PROVISIONED');
    const result={version:row.version,head:row.digest};proofOk(result);
    if(result.version===0&&result.head!==genesis(scope))fail('ANCHOR_GENESIS_MISMATCH');
    return result;
  }
  // Only an independently authorized provisioning operation for a NEW stream.
  provisionEmpty(scope,committed) {
    scopeOk(scope);proofOk(committed);
    const initial={version:0,head:genesis(scope)};
    if(!same(initial,committed))fail('ANCHOR_REQUIRES_EMPTY_STREAM');
    return this.#tx(()=>{
      if(this.#db.prepare('SELECT 1 FROM rollback_anchor_v1 WHERE tenant=? AND actor=? AND state_name=?').get(...scope))fail('ANCHOR_ALREADY_PROVISIONED');
      this.#db.prepare('INSERT INTO rollback_anchor_v1 VALUES(?,?,?,?,?)').run(...scope,initial.version,initial.head);
      return initial;
    });
  }
  read(scope){scopeOk(scope);return this.#read(scope);}
  // committed must come from an authenticated journal read/commit receipt,
  // not from an untrusted guest. No distributed atomic commit is implied.
  advance(scope,expected,events,committed) {
    scopeOk(scope);proofOk(expected);proofOk(committed);
    if(!Array.isArray(events)||events.length<1||events.length>256)fail('ANCHOR_BATCH_LIMIT');
    return this.#tx(()=>{
      const current=this.#read(scope);
      if(!same(current,expected))fail('ANCHOR_CAS_CONFLICT');
      const next=extend(current,events,256);
      if(!same(next,committed))fail('ANCHOR_COMMIT_PROOF_MISMATCH');
      const update=this.#db.prepare('UPDATE rollback_anchor_v1 SET version=?,digest=? WHERE tenant=? AND actor=? AND state_name=? AND version=? AND digest=?').run(next.version,next.head,...scope,current.version,current.head);
      if(update.changes!==1)fail('ANCHOR_CAS_CONFLICT');
      return next;
    });
  }
  // Verify the anchored prefix, not merely an equal final state. An unanchored
  // suffix may exist after a journal commit but before external publication.
  verifyHistory(scope,events,committed) {
    scopeOk(scope);proofOk(committed);
    const anchor=this.read(scope);
    if(committed.version<anchor.version)fail('ANCHOR_ROLLBACK');
    let reached=anchor.version===0, state={version:0,head:genesis(scope)}, count=0, bytes=0;
    for(const event of events){
      if(++count>262144||!event||!Buffer.isBuffer(event.payload)||event.payload.length>16777216-bytes)fail('ANCHOR_PROOF_LIMIT');
      bytes+=event.payload.length;state=extend(state,[event],1);
      if(state.version===anchor.version){if(!same(state,anchor))fail('ANCHOR_PREFIX_MISMATCH');reached=true;}
    }
    if(!reached||!same(state,committed))fail('ANCHOR_COMMIT_PROOF_MISMATCH');
    // A concurrent anchor advance must not turn this into a stale success.
    if(!same(this.read(scope),anchor))fail('ANCHOR_CAS_CONFLICT');
    return {anchor,committed:state,unanchoredEvents:state.version-anchor.version};
  }
}
