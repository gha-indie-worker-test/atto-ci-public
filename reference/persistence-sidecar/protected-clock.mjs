// Trusted host reference. Use an independently administered storage authority.
// Never accept time samples from untrusted guests. This is not a time oracle.
import {DatabaseSync} from 'node:sqlite';
import {openSync,closeSync,statSync} from 'node:fs';
import {isAbsolute} from 'node:path';
const fail=code=>{throw Error(code)};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const id=s=>typeof s==='string'&&s.length>0&&Buffer.byteLength(s)<=128&&s===s.normalize('NFC')&&!/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(s);
function scopeOk(s){if(!Array.isArray(s)||s.length!==3||!s.every(id))fail('INVALID_CLOCK_SCOPE')}
export class ProtectedClockStore {
  #db;
  constructor(path,{create=false}={}){
    if(typeof path!=='string'||!isAbsolute(path)||path.includes('\0'))fail('INVALID_CLOCK_PATH');
    if(create)closeSync(openSync(path,'wx',0o600));else if(!statSync(path).isFile())fail('CLOCK_FILE_REQUIRED');
    this.#db=new DatabaseSync(path);
    try{
      const d=this.#db;d.exec('PRAGMA busy_timeout=5000;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL');
      if(d.prepare('PRAGMA journal_mode').get().journal_mode!=='wal'||d.prepare('PRAGMA synchronous').get().synchronous!==2)fail('CLOCK_DURABILITY_REQUIRED');
      if(create)d.exec(`BEGIN IMMEDIATE;CREATE TABLE clock_meta_v1(schema INTEGER PRIMARY KEY CHECK(schema=1));INSERT INTO clock_meta_v1 VALUES(1);
        CREATE TABLE protected_clock_v1(tenant TEXT NOT NULL,authority TEXT NOT NULL,purpose TEXT NOT NULL,floor INTEGER NOT NULL CHECK(floor>=0),PRIMARY KEY(tenant,authority,purpose));
        CREATE TRIGGER clock_no_delete BEFORE DELETE ON protected_clock_v1 BEGIN SELECT RAISE(ABORT,'CLOCK_DELETE_DENIED'); END;
        CREATE TRIGGER clock_monotonic BEFORE UPDATE ON protected_clock_v1 WHEN NEW.floor<OLD.floor OR NEW.tenant<>OLD.tenant OR NEW.authority<>OLD.authority OR NEW.purpose<>OLD.purpose BEGIN SELECT RAISE(ABORT,'CLOCK_NON_MONOTONIC'); END;COMMIT;`);
      if(d.prepare('SELECT schema FROM clock_meta_v1').get()?.schema!==1)fail('CLOCK_SCHEMA_REQUIRED');d.prepare('SELECT floor FROM protected_clock_v1 LIMIT 0');
    }catch(e){this.#db.close();throw e}
  }
  close(){this.#db.close()}
  #tx(fn){this.#db.exec('BEGIN IMMEDIATE');try{const r=fn();this.#db.exec('COMMIT');return r}catch(e){try{this.#db.exec('ROLLBACK')}catch{}throw e}}
  read(scope){scopeOk(scope);const r=this.#db.prepare('SELECT floor FROM protected_clock_v1 WHERE tenant=? AND authority=? AND purpose=?').get(...scope);if(!r)fail('CLOCK_NOT_PROVISIONED');if(!uint(r.floor))fail('CORRUPT_CLOCK');return r.floor}
  // Explicit administration, never auto-provision on ordinary observation.
  provision(scope,initial){scopeOk(scope);if(!uint(initial))fail('INVALID_CLOCK_SAMPLE');return this.#tx(()=>{if(this.#db.prepare('SELECT 1 FROM protected_clock_v1 WHERE tenant=? AND authority=? AND purpose=?').get(...scope))fail('CLOCK_ALREADY_PROVISIONED');this.#db.prepare('INSERT INTO protected_clock_v1 VALUES(?,?,?,?)').run(...scope,initial);return initial})}
  observe(scope,sample){scopeOk(scope);if(!uint(sample))fail('INVALID_CLOCK_SAMPLE');return this.#tx(()=>{const old=this.read(scope);if(sample<old)fail('CLOCK_REGRESSION');if(sample>old){const r=this.#db.prepare('UPDATE protected_clock_v1 SET floor=? WHERE tenant=? AND authority=? AND purpose=? AND floor=?').run(sample,...scope,old);if(r.changes!==1)fail('CLOCK_CAS_CONFLICT')}return sample})}
}
// This commits the trusted sample before the dependent local transaction can
// use it. A subsequent local rollback cannot roll back the independent floor.
export function protectedClock({store,scope,clock=Date.now}){
  scopeOk(scope);if(!store||typeof store.observe!=='function'||typeof store.read!=='function'||typeof clock!=='function')fail('INVALID_CLOCK_CONFIG');const key=[...scope];store.read(key);return ()=>{const sample=clock();const observed=store.observe(key,sample);if(!uint(sample)||observed!==sample)fail('INVALID_CLOCK_RECEIPT');return observed};
}
