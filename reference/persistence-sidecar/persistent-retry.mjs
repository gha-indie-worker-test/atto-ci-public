// Trusted host advisory scheduling. Never authorizes a claim or acknowledgment.
import {DatabaseSync} from 'node:sqlite';
const fail=c=>{throw Error(c)};
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export class PersistentRetrySchedule {
  #db;#base;#cap;#limit;#clock;#random;
  constructor({path,baseMs=100,capMs=30000,maxRoutes=256,clock=Date.now,random=Math.random}={}){
    if(typeof path!=='string'||!path||path===':memory:'||path.startsWith('file:')||!integer(baseMs,1,86400000)||!integer(capMs,baseMs,86400000)||!integer(maxRoutes,1,256)||typeof clock!=='function'||typeof random!=='function')fail('INVALID_RETRY_CONFIG');
    this.#base=baseMs;this.#cap=capMs;this.#limit=maxRoutes;this.#clock=clock;this.#random=random;
    this.#db=new DatabaseSync(path);
    try{
      this.#db.exec('PRAGMA busy_timeout=2500;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL');
      if(this.#db.prepare('PRAGMA journal_mode').get().journal_mode!=='wal'||this.#db.prepare('PRAGMA synchronous').get().synchronous!==2)fail('RETRY_NOT_DURABLE');
      this.#tx(()=>{
        this.#db.exec('CREATE TABLE IF NOT EXISTS retry_config_v1(id INTEGER PRIMARY KEY CHECK(id=1),base INTEGER NOT NULL,cap INTEGER NOT NULL,max_routes INTEGER NOT NULL,floor INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS retry_routes_v1(route TEXT PRIMARY KEY NOT NULL,generation INTEGER NOT NULL,attempt INTEGER NOT NULL,due INTEGER NOT NULL)');
        this.#db.prepare('INSERT OR IGNORE INTO retry_config_v1 VALUES(1,?,?,?,0)').run(baseMs,capMs,maxRoutes);
        this.#config();
      });
    }catch(e){this.#db.close();throw e}
  }
  close(){this.#db.close()}
  #tx(fn){this.#db.exec('BEGIN IMMEDIATE');try{const r=fn();this.#db.exec('COMMIT');return r}catch(e){try{this.#db.exec('ROLLBACK')}catch{}throw e}}
  #config(){const r=this.#db.prepare('SELECT base,cap,max_routes,floor FROM retry_config_v1 WHERE id=1').get();if(!r||r.base!==this.#base||r.cap!==this.#cap||r.max_routes!==this.#limit||!integer(r.floor,0,Number.MAX_SAFE_INTEGER-this.#cap))fail('RETRY_CONFIG_MISMATCH');return r}
  #now(){const r=this.#config(),now=this.#clock();if(!integer(now,r.floor,Number.MAX_SAFE_INTEGER-this.#cap))fail('CLOCK_REGRESSION');this.#db.prepare('UPDATE retry_config_v1 SET floor=? WHERE id=1').run(now);return now}
  #key(k){if(typeof k!=='string'||!k||Buffer.byteLength(k)>1024||/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(k))fail('INVALID_RETRY_ROUTE');return k}
  #read(k){const r=this.#db.prepare('SELECT generation,attempt,due FROM retry_routes_v1 WHERE route=?').get(k);if(r&&(!integer(r.generation,0,Number.MAX_SAFE_INTEGER)||!integer(r.attempt,0,32)||!integer(r.due,0,Number.MAX_SAFE_INTEGER)||(r.attempt===0&&r.due!==0)||(r.attempt>0&&r.due===0)))fail('CORRUPT_RETRY_STATE');return r}
  inspect(k){k=this.#key(k);return this.#tx(()=>{
    const now=this.#now();let r=this.#read(k);
    if(!r){if(this.#db.prepare('SELECT count(*) n FROM retry_routes_v1').get().n>=this.#limit)fail('RETRY_BACKPRESSURE');this.#db.prepare('INSERT INTO retry_routes_v1 VALUES(?,0,0,0)').run(k);r={generation:0,attempt:0,due:0}}
    return {route:k,...r,ready:now>=r.due};
  })}
  record(ticket,failed){const k=this.#key(ticket?.route);if(!integer(ticket?.generation,0,Number.MAX_SAFE_INTEGER)||typeof failed!=='boolean')fail('INVALID_RETRY_TICKET');return this.#tx(()=>{
    const now=this.#now(),r=this.#read(k);if(!r||r.generation!==ticket.generation)return {status:'stale'};
    if(now<r.due)return {status:'deferred'};
    if(r.generation===Number.MAX_SAFE_INTEGER)fail('RETRY_GENERATION_EXHAUSTED');
    let attempt=0,due=0,delay=0;
    if(failed){attempt=Math.min(r.attempt+1,32);const max=Math.min(this.#cap,this.#base*2**(attempt-1)),half=Math.floor(max/2),jitter=this.#random();if(!Number.isFinite(jitter)||jitter<0||jitter>=1)fail('INVALID_JITTER');delay=Math.max(1,Math.floor(half+jitter*(max-half)));due=now+delay}
    this.#db.prepare('UPDATE retry_routes_v1 SET generation=?,attempt=?,due=? WHERE route=? AND generation=?').run(r.generation+1,attempt,due,k,r.generation);
    return {status:'recorded',generation:r.generation+1,attempt,delay,due};
  })}
}
