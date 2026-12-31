// Trusted synchronous SQLite host reference. Never run on an actor dispatcher.
import {createHash} from 'node:crypto';
const fail=code=>{throw new Error(code)};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const ident=s=>typeof s==='string'&&s.length>0&&s===s.normalize('NFC')&&Buffer.byteLength(s)<=128&&!/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(s);
const digest=(parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const bytes=b=>Buffer.isBuffer(b)&&b.length<=1048576;
const max=Number.MAX_SAFE_INTEGER;
export class DeliveryProjection {
  #db; #tenant; #prove; #clock;
  constructor({db,tenantId,prove,clock=Date.now}) {
    if(!db||!ident(tenantId)||typeof prove!=='function'||typeof clock!=='function')fail('INVALID_PROVIDER');
    this.#db=db;this.#tenant=tenantId;this.#prove=prove;this.#clock=clock;
    db.exec(`CREATE TABLE IF NOT EXISTS delivery_clock_v1(tenant TEXT,actor TEXT,state_name TEXT,now_ms INTEGER NOT NULL,PRIMARY KEY(tenant,actor,state_name));
      CREATE TABLE IF NOT EXISTS delivery_lease_v1(tenant TEXT,actor TEXT,state_name TEXT,op_id TEXT,ordinal INTEGER,owner TEXT NOT NULL,epoch INTEGER NOT NULL,generation INTEGER NOT NULL,deadline INTEGER NOT NULL,acked INTEGER NOT NULL,PRIMARY KEY(tenant,actor,state_name,op_id,ordinal));
      CREATE TABLE IF NOT EXISTS delivery_route_v1(tenant TEXT NOT NULL,actor TEXT NOT NULL,state_name TEXT NOT NULL,consumer TEXT NOT NULL,PRIMARY KEY(tenant,actor,state_name));
      CREATE TRIGGER IF NOT EXISTS delivery_route_no_update BEFORE UPDATE ON delivery_route_v1 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_DELIVERY_ROUTE'); END;
      CREATE TRIGGER IF NOT EXISTS delivery_route_no_delete BEFORE DELETE ON delivery_route_v1 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_DELIVERY_ROUTE'); END;
      CREATE TABLE IF NOT EXISTS projection_state_v1(tenant TEXT,actor TEXT,state_name TEXT,projection TEXT,version INTEGER NOT NULL,op_id TEXT NOT NULL,state BLOB NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(tenant,actor,state_name,projection));`);
  }
  #scope(x) {
    if(!x||x.tenantId!==this.#tenant)fail('WRONG_TENANT');
    if(!ident(x.actor)||!ident(x.stateName)||!uint(x.epoch)||x.epoch<1)fail('INVALID_SCOPE');
    return [x.tenantId,x.actor,x.stateName];
  }
  #tx(x,body) {
    const k=this.#scope(x),db=this.#db;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(db.prepare('SELECT epoch FROM fences WHERE tenant=? AND actor=?').get(k[0],k[1])?.epoch!==x.epoch)fail('STALE_EPOCH');
      const result=body(k);db.exec('COMMIT');return result;
    }catch(e){try{db.exec('ROLLBACK')}catch{}throw e}
  }
  #proof(x,opId) {
    if(!ident(opId))fail('INVALID_OPERATION_ID');
    const p=this.#prove({...x,opId});
    if(!p||!uint(p.firstVersion)||p.firstVersion<1||!uint(p.version)||p.version<p.firstVersion||!Array.isArray(p.messages)||p.messages.length>256||!p.messages.every(bytes))fail('UNVERIFIED_COMMAND');
    return p;
  }
  #requireRoute(k,x) {
    const row=this.#db.prepare('SELECT consumer FROM delivery_route_v1 WHERE tenant=? AND actor=? AND state_name=?').get(...k);
    if(row&&row.consumer!==x.consumerId)fail('DELIVERY_ROUTE_CONFLICT');
    if(!row&&x.consumerId!==undefined)fail('DELIVERY_ROUTE_REQUIRED');
  }
  #message(x) {
    const p=this.#proof(x,x.opId);
    if(!uint(x.ordinal)||x.ordinal>=p.messages.length)fail('INVALID_MESSAGE');
    return Buffer.from(p.messages[x.ordinal]);
  }
  #now(k) {
    const db=this.#db,now=this.#clock();
    if(!uint(now))fail('INVALID_CLOCK');
    const old=db.prepare('SELECT now_ms FROM delivery_clock_v1 WHERE tenant=? AND actor=? AND state_name=?').get(...k);
    if(old&&(!uint(old.now_ms)||now<old.now_ms))fail('CLOCK_REGRESSION');
    db.prepare('INSERT INTO delivery_clock_v1 VALUES(?,?,?,?) ON CONFLICT(tenant,actor,state_name) DO UPDATE SET now_ms=excluded.now_ms').run(...k,now);
    return now;
  }
  #lease(k,x) {
    const row=this.#db.prepare('SELECT owner,epoch,generation,deadline,acked FROM delivery_lease_v1 WHERE tenant=? AND actor=? AND state_name=? AND op_id=? AND ordinal=?').get(...k,x.opId,x.ordinal);
    if(row&&(!ident(row.owner)||!uint(row.epoch)||row.epoch<1||!uint(row.generation)||row.generation<1||!uint(row.deadline)||![0,1].includes(row.acked)))fail('CORRUPT_DELIVERY_LEASE');
    return row;
  }
  claim(x) {
    if(!x||!ident(x.owner)||!uint(x.ttlMs)||x.ttlMs<1||x.ttlMs>86400000)fail('INVALID_LEASE');
    return this.#tx(x,k=>{
      this.#requireRoute(k,x);
      const payload=this.#message(x),now=this.#now(k),old=this.#lease(k,x);
      if(old?.acked)return {status:'acknowledged'};
      if(old&&now<old.deadline)return {status:'busy',deadline:old.deadline};
      if(now>max-x.ttlMs||old?.generation===max)fail('LEASE_EXHAUSTED');
      const generation=(old?.generation??0)+1,deadline=now+x.ttlMs;
      this.#db.prepare('INSERT INTO delivery_lease_v1 VALUES(?,?,?,?,?,?,?,?,?,0) ON CONFLICT(tenant,actor,state_name,op_id,ordinal) DO UPDATE SET owner=excluded.owner,epoch=excluded.epoch,generation=excluded.generation,deadline=excluded.deadline,acked=0').run(...k,x.opId,x.ordinal,x.owner,x.epoch,generation,deadline);
      return {status:'claimed',generation,deadline,payload};
    });
  }
  complete(x) {
    if(!x||!ident(x.owner)||!uint(x.generation)||x.generation<1)fail('INVALID_LEASE');
    return this.#tx(x,k=>{
      this.#requireRoute(k,x);
      this.#message(x);const now=this.#now(k),old=this.#lease(k,x);
      if(!old||old.owner!==x.owner||old.epoch!==x.epoch||old.generation!==x.generation)return {status:'stale_lease'};
      if(now>=old.deadline)return {status:'expired'};
      if(old.acked)return {status:'acknowledged',duplicate:true};
      this.#db.prepare('UPDATE delivery_lease_v1 SET acked=1 WHERE tenant=? AND actor=? AND state_name=? AND op_id=? AND ordinal=?').run(...k,x.opId,x.ordinal);
      return {status:'acknowledged',duplicate:false};
    });
  }
  // Discovery is advisory; only claim() grants a lease. Restart the scan
  // after reaching the fixed high-water mark to revisit expired busy messages.
  discover(x) {
    const after=x?.afterVersion??0,limit=x?.limit??16;
    if(!uint(after)||!uint(limit)||limit<1||limit>16)fail('INVALID_DISCOVERY_CURSOR');
    return this.#tx(x,k=>{
      const now=this.#now(k),db=this.#db;
      const head=db.prepare('SELECT version FROM heads WHERE tenant=? AND actor=? AND state_name=?').get(...k)?.version??0;
      const through=x.throughVersion??head;
      if(!uint(head)||!uint(through)||through>head||after>through)fail('INVALID_DISCOVERY_CURSOR');
      const rows=db.prepare('SELECT op_id,last_version FROM command_commits WHERE tenant=? AND actor=? AND state_name=? AND last_version>? AND last_version<=? ORDER BY last_version,op_id LIMIT ?').all(...k,after,through,limit+1);
      let cursor=after;const messages=[];
      for(let i=0;i<Math.min(rows.length,limit);i++){
        const row=rows[i];
        if(!uint(row.last_version)||row.last_version<=cursor||rows[i+1]?.last_version===row.last_version)fail('CORRUPT_DISCOVERY_ORDER');
        const proof=this.#proof(x,row.op_id);
        if(proof.version!==row.last_version)fail('UNVERIFIED_COMMAND');
        cursor=row.last_version;
        for(let ordinal=0;ordinal<proof.messages.length;ordinal++){
          const lease=this.#lease(k,{opId:row.op_id,ordinal});
          if(!lease?.acked&&(!lease||now>=lease.deadline))messages.push({opId:row.op_id,ordinal,version:row.last_version});
        }
      }
      return {throughVersion:through,afterVersion:cursor,done:rows.length<=limit,messages};
    });
  }
  bindConsumer(x) {
    if(!ident(x?.consumerId))fail('INVALID_CONSUMER');
    return this.#tx(x,k=>{
      const existing=this.#db.prepare('SELECT consumer FROM delivery_route_v1 WHERE tenant=? AND actor=? AND state_name=?').get(...k);
      if(existing){if(existing.consumer!==x.consumerId)fail('DELIVERY_ROUTE_CONFLICT');return existing.consumer;}
      if(this.#db.prepare('SELECT 1 FROM delivery_lease_v1 WHERE tenant=? AND actor=? AND state_name=? LIMIT 1').get(...k))fail('DELIVERY_ROUTE_MIGRATION_REQUIRED');
      this.#db.prepare('INSERT INTO delivery_route_v1 VALUES(?,?,?,?)').run(...k,x.consumerId);return x.consumerId;
    });
  }
  #projection(k,x) {
    if(!ident(x.projection))fail('INVALID_PROJECTION');
    const row=this.#db.prepare('SELECT version,op_id,length(state) AS n,CASE WHEN typeof(state)=\'blob\' THEN coalesce(substr(state,1,1048577),zeroblob(0)) ELSE NULL END AS state,digest FROM projection_state_v1 WHERE tenant=? AND actor=? AND state_name=? AND projection=?').get(...k,x.projection);
    if(!row)return {version:0,opId:null,state:null};
    if(!uint(row.version)||row.version<1||!ident(row.op_id)||!uint(row.n)||row.n>1048576||!(row.state instanceof Uint8Array)||row.state.length!==row.n)fail('CORRUPT_PROJECTION');
    const state=Buffer.from(row.state);
    if(row.digest!==digest(['atto.projection.v1',...k,x.projection,row.version,row.op_id,state.toString('base64')])||this.#proof(x,row.op_id).version!==row.version)fail('CORRUPT_PROJECTION');
    return {version:row.version,opId:row.op_id,state};
  }
  readProjection(x) {return this.#tx(x,k=>this.#projection(k,x))}
  // Caller is a trusted deterministic reducer driver; this API does not prove the reducer.
  advanceProjection(x) {
    if(!x||!uint(x.expectedVersion)||!bytes(x.state))fail('INVALID_PROJECTION_WRITE');
    return this.#tx(x,k=>{
      const old=this.#projection(k,x),p=this.#proof(x,x.opId);
      if(p.firstVersion!==x.expectedVersion+1)return {status:'conflict',version:old.version};
      if(old.version===p.version&&old.opId===x.opId&&old.state.equals(x.state))return {status:'committed',version:old.version,duplicate:true};
      if(old.version!==x.expectedVersion)return {status:'conflict',version:old.version};
      const d=digest(['atto.projection.v1',...k,x.projection,p.version,x.opId,x.state.toString('base64')]);
      this.#db.prepare('INSERT INTO projection_state_v1 VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(tenant,actor,state_name,projection) DO UPDATE SET version=excluded.version,op_id=excluded.op_id,state=excluded.state,digest=excluded.digest').run(...k,x.projection,p.version,x.opId,Buffer.from(x.state),d);
      return {status:'committed',version:p.version,duplicate:false};
    });
  }
}
