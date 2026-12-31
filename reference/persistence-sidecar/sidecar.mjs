// Executable host-side REFERENCE MODEL ONLY: not an Oreslang guest actor/runtime.
// Node 22+ built-in SQLite, WAL and synchronous=FULL. For trusted single-writer tests.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { DeliveryProjection } from './delivery-projection.mjs';
import {replayAndDigest,verifyAnchor} from './replay-verification.mjs';
import {JournalChain} from './journal-chain.mjs';

export class AdmissionError extends Error {
  constructor(code) { super(code); this.name = 'AdmissionError'; this.code = code; }
}
const fail = (code) => { throw new AdmissionError(code); };
const writeOne = result => { if(result.changes!==1)fail('DURABLE_WRITE_SUPPRESSED'); };
const ident = (s) => typeof s === 'string' && s.length > 0 && s.length <= 128 &&
  s === s.normalize('NFC') &&
  !/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(s) && Buffer.byteLength(s, 'utf8') <= 128;
const uint = (n) => Number.isSafeInteger(n) && n >= 0;
const hash_bytes = (b) => createHash('sha256').update(b).digest('hex');
const events_digest = (schemaVersion, events) => hash_bytes(Buffer.from(JSON.stringify([
  schemaVersion,events.map(b=>b.toString('base64'))
])));
const outbox_digest = messages => hash_bytes(Buffer.from(JSON.stringify(['atto.command.outbox.v1',messages.map(b=>b.toString('base64'))])));
const hash_command_attempt = (e) => hash_bytes(Buffer.from(JSON.stringify([
  e.tenantId,e.actor,e.stateName,e.opId,e.epoch,e.expectedVersion,
  e.schemaVersion,e.commandHash,e.events.map(b=>b.toString('base64')),
  e.resultBytes.toString('base64'),e.outboxDigest
])));
const checkpoint_hash = (e) => hash_bytes(Buffer.from(JSON.stringify([
  e.tenantId,e.actor,e.stateName,e.version,e.schemaVersion,e.payload.toString('base64')
])));
const key = (e) => JSON.stringify([e.actor, e.stateName, e.opId]);
const digest = (e) => createHash('sha256').update(JSON.stringify([
  e.tenantId,e.actor,e.stateName,e.opId,e.epoch,e.expectedVersion,
  e.kind,e.schemaVersion,e.payload.toString('base64')
])).digest('hex');

export class BatchPersistenceSidecar {
  #delivery; #chain;
  constructor({ path, tenantId, maxQueuedBytes = 4 * 1024 * 1024,
    maxPayloadBytes = 64 * 1024, maxQueuedEntries = 4096, maxBatchEntries = 256, maxBatchBytes = 1024 * 1024, maxReplayEvents = 10000, maxIndexedCommands = 262144, deliveryClock = Date.now }) {
    if (!ident(tenantId) || !ident(path)) fail('INVALID_CONFIG');
    if (![maxQueuedBytes,maxPayloadBytes,maxQueuedEntries,maxBatchEntries,maxBatchBytes].every(n => uint(n) && n > 0)) fail('INVALID_CONFIG');
    if(!uint(maxReplayEvents)||maxReplayEvents<1||maxReplayEvents>10000||!uint(maxIndexedCommands)||maxIndexedCommands<1||maxIndexedCommands>262144)fail('INVALID_CONFIG');
    this.maxReplayEvents=maxReplayEvents;
    this.maxIndexedCommands=maxIndexedCommands;
    this.tenantId = tenantId;
    this.maxQueuedBytes = maxQueuedBytes;
    this.maxPayloadBytes = maxPayloadBytes;
    this.maxQueuedEntries = maxQueuedEntries;
    this.maxBatchEntries = maxBatchEntries;
    this.maxBatchBytes = maxBatchBytes;
    this.queuedBytes = 0;
    this.queue = [];
    this.pending = new Map();
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS fences (tenant TEXT NOT NULL, actor TEXT NOT NULL,
        epoch INTEGER NOT NULL, PRIMARY KEY(tenant,actor));
      CREATE TABLE IF NOT EXISTS heads (tenant TEXT NOT NULL, actor TEXT NOT NULL,
        state_name TEXT NOT NULL, version INTEGER NOT NULL,
        PRIMARY KEY(tenant,actor,state_name));
      CREATE TABLE IF NOT EXISTS snapshots (tenant TEXT NOT NULL, actor TEXT NOT NULL,
        state_name TEXT NOT NULL, version INTEGER NOT NULL, schema_version INTEGER NOT NULL,
        payload BLOB NOT NULL, payload_hash TEXT, operation_digest TEXT,
        PRIMARY KEY(tenant,actor,state_name));
      CREATE TABLE IF NOT EXISTS events (tenant TEXT NOT NULL, actor TEXT NOT NULL,
        state_name TEXT NOT NULL, version INTEGER NOT NULL, schema_version INTEGER NOT NULL,
        op_id TEXT NOT NULL, payload BLOB NOT NULL,
        PRIMARY KEY(tenant,actor,state_name,version));
      CREATE TABLE IF NOT EXISTS operations (tenant TEXT NOT NULL, actor TEXT NOT NULL,
        state_name TEXT NOT NULL, op_id TEXT NOT NULL, digest TEXT NOT NULL,
        version INTEGER NOT NULL, kind TEXT NOT NULL, payload_hash TEXT,
        origin_epoch INTEGER,
        PRIMARY KEY(tenant,actor,state_name,op_id));
      CREATE TABLE IF NOT EXISTS command_commits (
        tenant TEXT NOT NULL, actor TEXT NOT NULL, state_name TEXT NOT NULL,
        op_id TEXT NOT NULL, command_hash TEXT NOT NULL,
        first_version INTEGER NOT NULL, last_version INTEGER NOT NULL,
        event_count INTEGER NOT NULL, events_digest TEXT, result_digest TEXT,
        result_bytes BLOB NOT NULL,
        PRIMARY KEY(tenant,actor,state_name,op_id));
      CREATE TABLE IF NOT EXISTS command_outbox_batches (
        tenant TEXT NOT NULL,actor TEXT NOT NULL,state_name TEXT NOT NULL,
        op_id TEXT NOT NULL,message_count INTEGER NOT NULL,digest TEXT NOT NULL,
        PRIMARY KEY(tenant,actor,state_name,op_id));
      CREATE TABLE IF NOT EXISTS command_outbox (
        tenant TEXT NOT NULL,actor TEXT NOT NULL,state_name TEXT NOT NULL,
        op_id TEXT NOT NULL,ordinal INTEGER NOT NULL,payload BLOB NOT NULL,
        PRIMARY KEY(tenant,actor,state_name,op_id,ordinal));
      -- This is distinct from a legacy snapshot event: no new stream version.
      CREATE TABLE IF NOT EXISTS checkpoints (
        tenant TEXT NOT NULL, actor TEXT NOT NULL, state_name TEXT NOT NULL,
        version INTEGER NOT NULL, schema_version INTEGER NOT NULL,
        payload BLOB NOT NULL, digest TEXT NOT NULL,
        PRIMARY KEY(tenant,actor,state_name));
      CREATE TABLE IF NOT EXISTS checkpoint_index_manifests (
        tenant TEXT NOT NULL, actor TEXT NOT NULL, state_name TEXT NOT NULL,
        version INTEGER NOT NULL, command_count INTEGER NOT NULL,
        command_digest TEXT NOT NULL,
        PRIMARY KEY(tenant,actor,state_name));
      -- Preserve the original domain events when moving a hot replay prefix.
      CREATE TABLE IF NOT EXISTS archived_events (
        tenant TEXT NOT NULL, actor TEXT NOT NULL, state_name TEXT NOT NULL,
        version INTEGER NOT NULL, schema_version INTEGER NOT NULL,
        op_id TEXT NOT NULL, payload BLOB NOT NULL,
        PRIMARY KEY(tenant,actor,state_name,version));
      CREATE TABLE IF NOT EXISTS checkpoint_event_manifests (
        tenant TEXT NOT NULL, actor TEXT NOT NULL, state_name TEXT NOT NULL,
        version INTEGER NOT NULL, digest TEXT NOT NULL,
        PRIMARY KEY(tenant,actor,state_name));
    `);
    // Additive, fail-closed upgrade: old snapshots lacking a trusted digest
    // cannot act as checkpoints for post-compaction recovery or deduplication.
    const snapshotColumns=this.db.prepare('PRAGMA table_info(snapshots)').all().map(r=>r.name);
    if(!snapshotColumns.includes('payload_hash'))
      this.db.exec('ALTER TABLE snapshots ADD COLUMN payload_hash TEXT');
    if(!snapshotColumns.includes('operation_digest'))
      this.db.exec('ALTER TABLE snapshots ADD COLUMN operation_digest TEXT');
    // Explicit fail-closed upgrade: previously saved command rows have no
    // trustworthy digest and cannot be acknowledged as durable duplicates.
    const commandColumns=this.db.prepare('PRAGMA table_info(command_commits)').all().map(r=>r.name);
    if(!commandColumns.includes('events_digest'))
      this.db.exec('ALTER TABLE command_commits ADD COLUMN events_digest TEXT');
    if(!commandColumns.includes('result_digest'))
      this.db.exec('ALTER TABLE command_commits ADD COLUMN result_digest TEXT');
    const operationColumns=this.db.prepare('PRAGMA table_info(operations)').all().map(r=>r.name);
    if(!operationColumns.includes('payload_hash'))
      this.db.exec('ALTER TABLE operations ADD COLUMN payload_hash TEXT');
    // Pre-upgrade rows never recorded their source epoch. Without that
    // value we cannot rederive their original operation digest safely;
    // retain them but require an authenticated migration before replay.
    if(!operationColumns.includes('origin_epoch'))
      this.db.exec('ALTER TABLE operations ADD COLUMN origin_epoch INTEGER');
    this.db.exec("CREATE TRIGGER IF NOT EXISTS immutable_command_commits_delete BEFORE DELETE ON command_commits BEGIN SELECT RAISE(ABORT,'IMMUTABLE_COMMAND_INDEX'); END; CREATE TRIGGER IF NOT EXISTS immutable_command_commits_update BEFORE UPDATE ON command_commits BEGIN SELECT RAISE(ABORT,'IMMUTABLE_COMMAND_INDEX'); END;");
    this.getFence = this.db.prepare('SELECT epoch FROM fences WHERE tenant=? AND actor=?');
    this.getOp = this.db.prepare('SELECT digest, version, kind, payload_hash, origin_epoch FROM operations WHERE tenant=? AND actor=? AND state_name=? AND op_id=?');
    this.getHead = this.db.prepare('SELECT version FROM heads WHERE tenant=? AND actor=? AND state_name=?');
    this.putHead = this.db.prepare('INSERT INTO heads VALUES(?,?,?,?) ON CONFLICT(tenant,actor,state_name) DO UPDATE SET version=excluded.version');
    this.getReplaySnapshot = this.db.prepare(
      'SELECT version,schema_version,length(payload) AS bytes,'+
      'CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload,payload_hash,operation_digest '+
      'FROM snapshots WHERE tenant=? AND actor=? AND state_name=?'
    );
    this.getReplayUsage = this.db.prepare(
      'SELECT COUNT(*) AS event_count,COALESCE(SUM(length(payload)),0) AS bytes,'+
      'MIN(version) AS first_version,MAX(version) AS last_version '+
      'FROM events WHERE tenant=? AND actor=? AND state_name=? AND version>?'
    );
    this.putSnapshot = this.db.prepare('INSERT INTO snapshots(tenant,actor,state_name,version,schema_version,payload,payload_hash,operation_digest) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(tenant,actor,state_name) DO UPDATE SET version=excluded.version, schema_version=excluded.schema_version, payload=excluded.payload, payload_hash=excluded.payload_hash, operation_digest=excluded.operation_digest');
    this.putEvent = this.db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?)');
    this.putOp = this.db.prepare('INSERT INTO operations(tenant,actor,state_name,op_id,digest,version,kind,payload_hash,origin_epoch) VALUES(?,?,?,?,?,?,?,?,?)');
    this.getCommand = this.db.prepare('SELECT command_hash,first_version,last_version,event_count,events_digest,result_digest,length(result_bytes) AS result_length,CASE WHEN typeof(result_bytes)=\'blob\' THEN coalesce(substr(result_bytes,1,1048577),zeroblob(0)) ELSE NULL END AS result_bytes FROM command_commits WHERE tenant=? AND actor=? AND state_name=? AND op_id=?');
    this.putCommand = this.db.prepare('INSERT INTO command_commits(tenant,actor,state_name,op_id,command_hash,first_version,last_version,event_count,events_digest,result_digest,result_bytes) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    this.putOutboxBatch=this.db.prepare('INSERT INTO command_outbox_batches VALUES(?,?,?,?,?,?)');
    this.putOutboxMessage=this.db.prepare('INSERT INTO command_outbox VALUES(?,?,?,?,?,?)');
    this.getOutboxBatch=this.db.prepare('SELECT message_count,digest FROM command_outbox_batches WHERE tenant=? AND actor=? AND state_name=? AND op_id=?');
    this.getOutboxMessages=this.db.prepare('SELECT ordinal,length(payload) AS bytes,CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload FROM command_outbox WHERE tenant=? AND actor=? AND state_name=? AND op_id=? ORDER BY ordinal');
    this.getCheckpoint = this.db.prepare('SELECT version,schema_version,length(payload) AS bytes,CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload,digest FROM checkpoints WHERE tenant=? AND actor=? AND state_name=?');
    this.putCheckpoint = this.db.prepare('INSERT INTO checkpoints VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant,actor,state_name) DO UPDATE SET version=excluded.version,schema_version=excluded.schema_version,payload=excluded.payload,digest=excluded.digest');
    this.getLegacySnapshot = this.db.prepare('SELECT version,schema_version,length(payload) AS bytes,CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload FROM snapshots WHERE tenant=? AND actor=? AND state_name=?');
    this.readCheckpointEvents = this.db.prepare('SELECT version,op_id,schema_version FROM events WHERE tenant=? AND actor=? AND state_name=? AND version>? AND version<=? ORDER BY version ASC');
    this.archiveCheckpointEvents = this.db.prepare(
      'INSERT INTO archived_events SELECT * FROM events WHERE tenant=? AND actor=? AND state_name=? AND version<=?');
    this.readArchive = this.db.prepare(
      'SELECT version,schema_version,op_id,length(payload) AS bytes,CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload FROM archived_events WHERE tenant=? AND actor=? AND state_name=? ORDER BY version');
    this.getArchiveManifest = this.db.prepare(
      'SELECT version,digest FROM checkpoint_event_manifests WHERE tenant=? AND actor=? AND state_name=?');
    this.putArchiveManifest = this.db.prepare(
      'INSERT INTO checkpoint_event_manifests VALUES(?,?,?,?,?) ON CONFLICT(tenant,actor,state_name) DO UPDATE SET version=excluded.version,digest=excluded.digest');
    this.pruneCheckpointEvents = this.db.prepare('DELETE FROM events WHERE tenant=? AND actor=? AND state_name=? AND version<=?');
    this.getCheckpointManifest = this.db.prepare('SELECT version,command_count,command_digest FROM checkpoint_index_manifests WHERE tenant=? AND actor=? AND state_name=?');
    this.putCheckpointManifest = this.db.prepare('INSERT INTO checkpoint_index_manifests VALUES(?,?,?,?,?,?) ON CONFLICT(tenant,actor,state_name) DO UPDATE SET version=excluded.version,command_count=excluded.command_count,command_digest=excluded.command_digest');
    this.db.exec('CREATE INDEX IF NOT EXISTS command_discovery_v1 ON command_commits(tenant,actor,state_name,last_version,op_id)');
    this.#chain=new JournalChain(this.db);
    this.#delivery = new DeliveryProjection({db:this.db,tenantId:this.tenantId,clock:deliveryClock,prove:x=>{
      const old=this.getCommand.get(x.tenantId,x.actor,x.stateName,x.opId);
      if(!old)return null;
      const proof=this.#commandProof(x.tenantId,x.actor,x.stateName,x.opId,old.command_hash);
      return {...proof,messages:this.#outboxProof(x.tenantId,x.actor,x.stateName,x.opId).messages};
    }});
    this.readIndexedCommands = this.db.prepare('SELECT op_id,command_hash,first_version,last_version,event_count,events_digest,result_digest,length(result_bytes) AS result_length,CASE WHEN typeof(result_bytes)=\'blob\' THEN coalesce(substr(result_bytes,1,1048577),zeroblob(0)) ELSE NULL END AS result_bytes FROM command_commits WHERE tenant=? AND actor=? AND state_name=? AND last_version<=? ORDER BY first_version ASC,op_id ASC');
  }
  // Cover the full retained command history through the checkpoint boundary.
  // Host-only O(N) audit, bounded to prevent unbounded checkpoint/recovery work.
  commandIndexDigest(tenantId,actor,stateName,version) {
    let count=0,covered=0;const h=createHash('sha256');
    for(const row of this.readIndexedCommands.iterate(tenantId,actor,stateName,version)) {
      if(++count>this.maxIndexedCommands)fail('COMMAND_INDEX_LIMIT_EXCEEDED');
      if(!ident(row.op_id) || typeof row.command_hash!=='string' ||
         !/^[0-9a-f]{64}$/.test(row.command_hash) ||
         !uint(row.first_version) || row.first_version!==covered+1 ||
         !uint(row.last_version) || !uint(row.event_count) ||
         row.last_version-row.first_version+1!==row.event_count ||
         !uint(row.result_length) || row.result_length>1048576 || !(row.result_bytes instanceof Uint8Array) || row.result_bytes.byteLength!==row.result_length || !/^[0-9a-f]{64}$/.test(row.events_digest??'') || !/^[0-9a-f]{64}$/.test(row.result_digest??'') || hash_bytes(Buffer.from(row.result_bytes))!==row.result_digest)fail('CORRUPT_COMMAND_INDEX');
      // node:sqlite returns a Uint8Array for BLOB columns, not a Buffer.
      h.update(JSON.stringify([row.op_id,row.command_hash,row.first_version,
        row.last_version,row.event_count,row.events_digest,row.result_digest,this.#outboxProof(tenantId,actor,stateName,row.op_id).digest,Buffer.from(row.result_bytes).toString('base64')])+'\n');
      covered=row.last_version;
    }
    if(covered!==version)fail('CORRUPT_COMMAND_INDEX');
    return {commandCount:count,commandDigest:h.digest('hex')};
  }
  archiveDigest(tenantId,actor,stateName,version) {
    return this.#archiveDigestWithTail(tenantId,actor,stateName,version,[]);
  }
  #archiveDigestWithTail(tenantId,actor,stateName,version,tail) {
    if(!uint(version)||version>262144)fail('ARCHIVE_LIMIT_EXCEEDED');
    let expected=1,bytes=0;
    const hash=createHash('sha256');
    hash.update(JSON.stringify(['atto.event.archive.v1',tenantId,actor,stateName])+'\n');
    const append=row=>{
      if(row.version!==expected||row.version>version||!ident(row.op_id)||
         !uint(row.schema_version)||row.schema_version<1||
         !uint(row.bytes)||row.bytes>1048576||row.bytes>16777216-bytes||
         !(row.payload instanceof Uint8Array)||row.payload.byteLength!==row.bytes)
        fail('CORRUPT_EVENT_ARCHIVE');
      bytes+=row.bytes;expected++;
      hash.update(JSON.stringify([row.version,row.schema_version,row.op_id,
        Buffer.from(row.payload).toString('base64')])+'\n');
    };
    for(const row of this.readArchive.iterate(tenantId,actor,stateName))append(row);
    for(const event of tail)append({version:event.version,schema_version:event.schemaVersion,
      op_id:event.opId,bytes:event.payload.length,payload:event.payload});
    if(expected!==version+1)fail('JOURNAL_GAP');
    return hash.digest('hex');
  }
  verifyCheckpointArchive(tenantId,actor,stateName,checkpoint) {
    const manifest=this.getArchiveManifest.get(tenantId,actor,stateName);
    if(!manifest||manifest.version!==checkpoint.version)
      fail('EVENT_ARCHIVE_MANIFEST_REQUIRED');
    if(this.archiveDigest(tenantId,actor,stateName,checkpoint.version)!==manifest.digest)
      fail('CORRUPT_EVENT_ARCHIVE');
  }
  verifyCheckpointIndex(tenantId,actor,stateName,checkpoint) {
    const manifest=this.getCheckpointManifest.get(tenantId,actor,stateName);
    if(!manifest || manifest.version!==checkpoint.version)
      fail('COMMAND_INDEX_MANIFEST_REQUIRED');
    const summary=this.commandIndexDigest(tenantId,actor,stateName,checkpoint.version);
    if(manifest.command_count!==summary.commandCount ||
       manifest.command_digest!==summary.commandDigest)
      fail('CORRUPT_COMMAND_INDEX');
    this.verifyCheckpointArchive(tenantId,actor,stateName,checkpoint);
  }
  // TRUSTED CONTROL PLANE ONLY: never expose this to a guest actor.
  grantEpoch({ tenantId, actor, epoch }) {
    if (tenantId !== this.tenantId) fail('WRONG_TENANT');
    if (!ident(actor) || !uint(epoch) || epoch < 1) fail('INVALID_EPOCH');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const old = this.getFence.get(tenantId, actor);
      if (old && epoch < old.epoch) fail('STALE_EPOCH');
      if (!old) writeOne(this.db.prepare('INSERT INTO fences VALUES(?,?,?)').run(tenantId, actor, epoch));
      else if (epoch > old.epoch) writeOne(this.db.prepare('UPDATE fences SET epoch=? WHERE tenant=? AND actor=?').run(epoch,tenantId,actor));
      if(this.getFence.get(tenantId,actor)?.epoch!==epoch)fail('DURABLE_WRITE_MISMATCH');
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  enqueue(input) {
    const {tenantId,actor,stateName,opId,epoch,expectedVersion,kind='snapshot',schemaVersion=1,payload} = input;
    if (tenantId !== this.tenantId) fail('WRONG_TENANT');
    if (![actor,stateName,opId].every(ident) || !uint(epoch) || epoch < 1 ||
      !uint(expectedVersion) || !uint(schemaVersion) || schemaVersion < 1 ||
      !['snapshot','event'].includes(kind) || !Buffer.isBuffer(payload)) fail('INVALID_WRITE');
    // Hard replay ceiling must not be relaxed by constructor batch limits:
    // otherwise the provider can commit data it will later refuse to restore.
    if (payload.byteLength > 1048576 || payload.byteLength > this.maxPayloadBytes ||
        payload.byteLength > this.maxBatchBytes) fail('PAYLOAD_TOO_LARGE');
    // Snapshot bytes are copied on admission so callers cannot mutate an enqueued write.
    const e = {tenantId,actor,stateName,opId,epoch,expectedVersion,kind,schemaVersion,payload:Buffer.from(payload)};
    const hash = digest(e), k = key(e);
    // Fence before any dedup receipt, including a retry of an already committed operation.
    if (this.getFence.get(tenantId,actor)?.epoch !== epoch) fail('STALE_EPOCH');
    if (this.getCommand.get(tenantId,actor,stateName,opId)) fail('OP_ID_CONFLICT');
    const existing = this.getOp.get(tenantId,actor,stateName,opId);
    if (existing) {
      this.db.exec('BEGIN');
      try {
        if(this.getFence.get(tenantId,actor)?.epoch!==epoch)fail('STALE_EPOCH');
        const current=this.getOp.get(tenantId,actor,stateName,opId);
        if(!current)fail('OUTCOME_UNKNOWN');
        if(!uint(current.origin_epoch) || current.origin_epoch<1 ||
           current.origin_epoch>e.epoch ||
           current.digest!==digest({...e,epoch:current.origin_epoch}))
          fail('OP_ID_CONFLICT');
        const proof=this.#legacyProof(e,current);
        this.db.exec('COMMIT');
        return {status:'committed',durable:true,duplicate:true,version:proof.version};
      } catch(err) {
        try{this.db.exec('ROLLBACK');}catch{}
        throw err;
      }
    }
    const queued = this.pending.get(k);
    if (queued) {
      if (queued.hash !== hash) fail('OP_ID_CONFLICT');
      return {status:'admitted',durable:false,duplicate:true};
    }
    // Reserve payload and all variable-length identifier bytes; 128 covers a fixed
    // minimum envelope charge, not a claim to measure all JS heap overhead.
    const charge = 128 + e.payload.length + Buffer.byteLength(e.actor) +
      Buffer.byteLength(e.stateName) + Buffer.byteLength(e.opId);
    if (this.queue.length >= this.maxQueuedEntries ||
      charge > this.maxQueuedBytes - this.queuedBytes) fail('BACKPRESSURE');
    this.queue.push({e,hash,k,charge});
    this.pending.set(k, {hash});
    this.queuedBytes += charge;
    return {status:'admitted',durable:false,duplicate:false};
  }
  // New logical command API; shares the existing queue, SQLite transaction and CAS.
  // Guest-supplied tenant and epoch are NEVER trusted production authority.
  enqueueCommand(input) {
    const {tenantId,actor,stateName,opId,epoch,expectedVersion,
      schemaVersion=1,commandBytes,events,resultBytes=Buffer.from('null'),outboxMessages=[]}=input??{};
    if (tenantId!==this.tenantId) fail('WRONG_TENANT');
    if (![actor,stateName,opId].every(ident) || !uint(epoch) || epoch<1 ||
        !uint(expectedVersion) || !uint(schemaVersion) || schemaVersion<1 ||
        !Buffer.isBuffer(commandBytes) || !Buffer.isBuffer(resultBytes) ||
        !Array.isArray(events) || events.length<1 ||
        events.length>this.maxBatchEntries || events.length>10000 ||
        !events.every(Buffer.isBuffer) || !Array.isArray(outboxMessages) || outboxMessages.length>256 || !outboxMessages.every(Buffer.isBuffer) || events.length+outboxMessages.length>this.maxBatchEntries)
      fail('INVALID_COMMAND_WRITE');
    const eventBytes=events.reduce((n,b)=>n+b.length,0);
    const outboxBytes=outboxMessages.reduce((n,b)=>n+b.length,0);
    const batchBytes=eventBytes+commandBytes.length+resultBytes.length+outboxBytes;
    if (commandBytes.length>1048576 || resultBytes.length>1048576 ||
        events.some(b=>b.length>1048576) || eventBytes>16777216 ||
        commandBytes.length>this.maxPayloadBytes || resultBytes.length>this.maxPayloadBytes ||
        events.some(b=>b.length>this.maxPayloadBytes) || outboxMessages.some(b=>b.length>1048576||b.length>this.maxPayloadBytes) || outboxBytes>16777216 || batchBytes>this.maxBatchBytes)
      fail('PAYLOAD_TOO_LARGE');
    const e={tenantId,actor,stateName,opId,epoch,expectedVersion,schemaVersion,
      kind:'command',commandBytes:Buffer.from(commandBytes),
      events:events.map(b=>Buffer.from(b)),resultBytes:Buffer.from(resultBytes),outboxMessages:outboxMessages.map(b=>Buffer.from(b)),eventBytes,batchBytes};
    e.outboxDigest=outbox_digest(e.outboxMessages);
    e.commandHash=hash_bytes(e.commandBytes);
    e.eventsDigest=events_digest(e.schemaVersion,e.events);
    e.resultDigest=hash_bytes(e.resultBytes);
    // Fence before dedup: stale actors cannot retrieve a prior success receipt.
    if(this.getFence.get(tenantId,actor)?.epoch!==epoch) fail('STALE_EPOCH');
    if(this.getCommand.get(tenantId,actor,stateName,opId))
      return this.#readCommandProof(tenantId,actor,stateName,opId,epoch,e.commandHash,e);
    if(this.getOp.get(tenantId,actor,stateName,opId))fail('OP_ID_CONFLICT');
    const k=key(e),attemptHash=hash_command_attempt(e),pending=this.pending.get(k);
    if(pending) {
      if(pending.hash!==attemptHash)fail('OP_ID_CONFLICT');
      return {opId,status:'admitted',durable:false,duplicate:true};
    }
    const charge=128+Buffer.byteLength(actor)+Buffer.byteLength(stateName)+
      Buffer.byteLength(opId)+e.commandBytes.length+e.resultBytes.length+
      eventBytes+outboxBytes+64*(e.events.length+e.outboxMessages.length);
    if(this.queue.length>=this.maxQueuedEntries || charge>this.maxQueuedBytes-this.queuedBytes)
      fail('BACKPRESSURE');
    this.queue.push({e,hash:attemptHash,k,charge});
    this.pending.set(k,{hash:attemptHash});this.queuedBytes+=charge;
    return {opId,status:'admitted',durable:false,duplicate:false};
  }
  // A durable command receipt is trustworthy only when its provider record
  // agrees with the persisted stream/snapshot, not merely an op-ID lookup.
  // This helper is called inside the caller's SQLite read/write transaction.
  // Legacy receipts are accepted only if the persisted event/snapshot still
  // matches the ORIGINAL operation's digest, schema and immutable bytes.
  // An operation ledger row alone cannot prove a durable journal entry.
  #legacyProof(e,op) {
    // The operation's epoch is historical; retries after supervisor fencing
    // use the current epoch but must have identical logical command bytes.
    if(!op || !uint(op.origin_epoch) || op.origin_epoch<1 ||
       op.origin_epoch>e.epoch ||
       op.digest!==digest({...e,epoch:op.origin_epoch}) ||
       op.kind!==e.kind || !uint(op.version) ||
       op.version!==e.expectedVersion+1)
      fail('COMMIT_MISMATCH');
    if(typeof op.payload_hash!=='string' ||
       !/^[0-9a-f]{64}$/.test(op.payload_hash))
      fail('UNVERIFIED_OPERATION');
    if(hash_bytes(e.payload)!==op.payload_hash)
      fail('COMMIT_MISMATCH');
    if(e.kind==='event') {
      const event=this.db.prepare(
        'SELECT schema_version,length(payload) AS bytes,'+
        'CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload,op_id FROM events '+
        'WHERE tenant=? AND actor=? AND state_name=? AND version=?'
      ).get(e.tenantId,e.actor,e.stateName,op.version);
      if(event) {
        // A present row must match exactly; never paper over corruption by
        // relying on a newer snapshot.
        if(event.schema_version!==e.schemaVersion ||
           event.op_id!==e.opId || event.bytes!==e.payload.length ||
           !(event.payload instanceof Uint8Array) ||
           !Buffer.from(event.payload).equals(e.payload))
          fail('INCOMPLETE_OPERATION_LEDGER');
      } else {
        // Compaction may delete a committed event only after a verified
        // snapshot covers its version. Recheck the entire active journal
        // in the current SQLite read/write transaction.
        const checkpoint=this.getReplaySnapshot.get(e.tenantId,e.actor,e.stateName);
        if(!checkpoint || checkpoint.version<op.version)
          fail('INCOMPLETE_OPERATION_LEDGER');
        const restored=this.#readState(e.tenantId,e.actor,e.stateName);
        if(!restored.snapshot || restored.snapshot.version<op.version)
          fail('INCOMPLETE_OPERATION_LEDGER');
      }
    } else {
      const snapshot=this.db.prepare(
        'SELECT version,schema_version,length(payload) AS bytes,'+
        'CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload,payload_hash,'+
        'operation_digest FROM snapshots '+
        'WHERE tenant=? AND actor=? AND state_name=?'
      ).get(e.tenantId,e.actor,e.stateName);
      if(!snapshot || snapshot.version<op.version)
        fail('INCOMPLETE_OPERATION_LEDGER');
      if(snapshot.version===op.version) {
        if(snapshot.schema_version!==e.schemaVersion ||
           snapshot.bytes!==e.payload.length ||
           !(snapshot.payload instanceof Uint8Array) ||
           !Buffer.from(snapshot.payload).equals(e.payload))
          fail('INCOMPLETE_OPERATION_LEDGER');
        this.#verifySnapshot(e.tenantId,e.actor,e.stateName,snapshot);
      } else {
        // An older checkpoint can be superseded by a newer verified
        // checkpoint without invalidating its historical operation ID.
        const restored=this.#readState(e.tenantId,e.actor,e.stateName);
        if(!restored.snapshot || restored.snapshot.version<op.version)
          fail('INCOMPLETE_OPERATION_LEDGER');
      }
    }
    return {opId:e.opId,status:'committed',durable:true,duplicate:true,
      version:op.version};
  }

  // A snapshot is not an authenticated checkpoint merely because its state
  // row has a version. Require BOTH exact durable BLOB digest and the snapshot
  // operation written in the same SQLite transaction. Digest+operation are
  // integrity evidence within the trusted provider, not an anti-tamper MAC.
  #verifySnapshot(tenantId,actor,stateName,saved) {
    if(!saved)return 0;
    if(!uint(saved.version) || saved.version<1 ||
       !uint(saved.schema_version) || saved.schema_version<1 ||
       !uint(saved.bytes) || saved.bytes>1048576 ||
       !(saved.payload instanceof Uint8Array) ||
       saved.payload.byteLength!==saved.bytes)fail('INVALID_ACTOR_SNAPSHOT');
    if(typeof saved.payload_hash!=='string' ||
       !/^[0-9a-f]{64}$/.test(saved.payload_hash))
      fail('UNVERIFIED_SNAPSHOT');
    if(hash_bytes(Buffer.from(saved.payload))!==saved.payload_hash)
      fail('CORRUPT_SNAPSHOT_PROOF');
    if(typeof saved.operation_digest!=='string' ||
       !/^[0-9a-f]{64}$/.test(saved.operation_digest))
      fail('UNVERIFIED_SNAPSHOT');
    const rows=this.db.prepare(
      'SELECT digest,payload_hash,origin_epoch,op_id FROM operations WHERE tenant=? AND actor=? '+
      'AND state_name=? AND kind=? AND version=? LIMIT 2'
    ).all(tenantId,actor,stateName,'snapshot',saved.version);
    if(rows.length!==1 || rows[0].digest!==saved.operation_digest ||
       !/^[0-9a-f]{64}$/.test(rows[0].payload_hash??''))
      fail('UNVERIFIED_SNAPSHOT');
    if(rows[0].payload_hash!==saved.payload_hash)
      fail('CORRUPT_SNAPSHOT_PROOF');
    const original=rows[0];
    if(!uint(original.origin_epoch) || original.origin_epoch<1 ||
       !ident(original.op_id))
      fail('UNVERIFIED_SNAPSHOT');
    // A payload_hash and operation_digest stored in this same database are
    // not independent if both can be rewritten. Recompute the original
    // full operation digest from the persisted source epoch and metadata.
    if(digest({tenantId,actor,stateName,opId:original.op_id,
       epoch:original.origin_epoch,expectedVersion:saved.version-1,
       kind:'snapshot',schemaVersion:saved.schema_version,
       payload:Buffer.from(saved.payload)})!==original.digest)
      fail('CORRUPT_SNAPSHOT_PROOF');
    return saved.version;
  }

  #indexedCheckpoint(tenantId,actor,stateName,head) {
    const cp=this.getCheckpoint.get(tenantId,actor,stateName);
    if(!cp) {
      if(this.getArchiveManifest.get(tenantId,actor,stateName)||
         this.getCheckpointManifest.get(tenantId,actor,stateName)||
         this.db.prepare('SELECT 1 FROM archived_events WHERE tenant=? AND actor=? AND state_name=? LIMIT 1').get(tenantId,actor,stateName))
        fail('ORPHANED_EVENT_ARCHIVE');
      return null;
    }
    if(this.getLegacySnapshot.get(tenantId,actor,stateName))fail('AMBIGUOUS_SNAPSHOT');
    if(!uint(cp.version)||cp.version<1||cp.version>head||!uint(cp.schema_version)||cp.schema_version<1||
       !uint(cp.bytes)||cp.bytes>1048576||!(cp.payload instanceof Uint8Array)||cp.payload.byteLength!==cp.bytes||
       cp.digest!==checkpoint_hash({tenantId,actor,stateName,version:cp.version,
         schemaVersion:cp.schema_version,payload:Buffer.from(cp.payload)}))
      fail('CORRUPT_CHECKPOINT');
    this.verifyCheckpointIndex(tenantId,actor,stateName,cp);
    return cp;
  }

  #outboxProof(tenantId,actor,stateName,opId) {
    const batch=this.getOutboxBatch.get(tenantId,actor,stateName,opId);
    // Pre-upgrade rows are not automatically certified as empty-outbox commands.
    if(!batch||!uint(batch.message_count)||batch.message_count>256||
       !/^[0-9a-f]{64}$/.test(batch.digest??''))fail('UNVERIFIED_COMMAND_OUTBOX');
    const messages=[];let bytes=0;
    for(const row of this.getOutboxMessages.iterate(tenantId,actor,stateName,opId)){
      if(row.ordinal!==messages.length||messages.length>=batch.message_count||
         !uint(row.bytes)||row.bytes>1048576||row.bytes>16777216-bytes||
         !(row.payload instanceof Uint8Array)||row.payload.byteLength!==row.bytes)
        fail('CORRUPT_COMMAND_OUTBOX');
      messages.push(Buffer.from(row.payload));bytes+=row.bytes;
    }
    if(messages.length!==batch.message_count||outbox_digest(messages)!==batch.digest)
      fail('CORRUPT_COMMAND_OUTBOX');
    return {digest:batch.digest,messages};
  }
  #commandProof(tenantId,actor,stateName,opId,commandHash,attempt=null) {
    const old=this.getCommand.get(tenantId,actor,stateName,opId);
    if(!old)return null;
    if(old.command_hash!==commandHash)fail('OP_ID_CONFLICT');
    const head=this.getHead.get(tenantId,actor,stateName)?.version??0;
    if(!uint(head)||!uint(old.first_version)||old.first_version<1||
       !uint(old.last_version)||old.last_version>head||
       !uint(old.event_count)||old.event_count<1||old.event_count>10000||
       old.last_version-old.first_version+1!==old.event_count||
       !uint(old.result_length)||old.result_length>1048576||!(old.result_bytes instanceof Uint8Array)||
       old.result_bytes.byteLength!==old.result_length)
      fail('CORRUPT_COMMAND_RECORD');
    if(typeof old.events_digest!=='string' ||
       !/^[0-9a-f]{64}$/.test(old.events_digest) ||
       typeof old.result_digest!=='string' ||
       !/^[0-9a-f]{64}$/.test(old.result_digest))
      fail('UNVERIFIED_COMMAND_RECORD');
    if(hash_bytes(Buffer.from(old.result_bytes))!==old.result_digest)
      fail('CORRUPT_COMMAND_RESULT');
    const outbox=this.#outboxProof(tenantId,actor,stateName,opId);
    // An append retry must match the original schema, ordered events, result and outbox.
    // Receipt-only lookup deliberately needs only the original command bytes.
    if(attempt && (attempt.eventsDigest!==old.events_digest ||
       attempt.resultDigest!==old.result_digest || attempt.outboxDigest!==outbox.digest)) fail('OP_ID_CONFLICT');
    const snap=this.db.prepare(
      'SELECT version,schema_version,length(payload) AS bytes,'+
      'CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload,payload_hash,operation_digest FROM snapshots '+
      'WHERE tenant=? AND actor=? AND state_name=?'
    ).get(tenantId,actor,stateName);
    const cp=this.#indexedCheckpoint(tenantId,actor,stateName,head);
    const snapshotVersion=cp?.version??this.#verifySnapshot(tenantId,actor,stateName,snap);
    if(snapshotVersion>head||
       (old.first_version<=snapshotVersion && old.last_version>snapshotVersion))
      fail('CORRUPT_COMMAND_RECORD');
    if(cp || old.last_version>snapshotVersion) {
      const table=cp&&old.last_version<=cp.version?'archived_events':'events';
      const rows=this.db.prepare(
        'SELECT version,schema_version,length(payload) AS bytes,'+
        'CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload '+
        'FROM '+table+' WHERE tenant=? AND actor=? AND state_name=? '+
        'AND op_id=? AND version BETWEEN ? AND ? ORDER BY version ASC'
      );
      let expected=old.first_version,total=0,schemaVersion=null;
      const events=[];
      for(const row of rows.iterate(tenantId,actor,stateName,opId,
                                    old.first_version,old.last_version)) {
        if(row.version!==expected || !uint(row.schema_version) ||
           row.schema_version<1 || !uint(row.bytes) || row.bytes>1048576 ||
           row.bytes>16777216-total ||
           !(row.payload instanceof Uint8Array) ||
           row.payload.byteLength!==row.bytes)
          fail('INCOMPLETE_COMMAND_JOURNAL');
        if(schemaVersion===null)schemaVersion=row.schema_version;
        if(row.schema_version!==schemaVersion)fail('INCOMPLETE_COMMAND_JOURNAL');
        total+=row.bytes;
        events.push(Buffer.from(row.payload));
        expected++;
      }
      if(expected!==old.last_version+1 ||
         events.length!==old.event_count ||
         events_digest(schemaVersion,events)!==old.events_digest)
        fail('INCOMPLETE_COMMAND_JOURNAL');
    }
    return {opId,status:'committed',durable:true,duplicate:true,
      firstVersion:old.first_version,version:old.last_version,
      eventCount:old.event_count,resultBytes:Buffer.from(old.result_bytes)};
  }
  verifyCommand({tenantId,actor,stateName,opId,epoch,commandBytes}={}) {
    if(tenantId!==this.tenantId)fail('WRONG_TENANT');
    if(![actor,stateName,opId].every(ident) || !uint(epoch) || epoch<1 ||
       !Buffer.isBuffer(commandBytes) || commandBytes.length>this.maxPayloadBytes)
      fail('INVALID_COMMAND_PROOF');
    return this.#readCommandProof(tenantId,actor,stateName,opId,epoch,hash_bytes(commandBytes));
  }
  // Trusted host API. Reads immutable messages under the same fenced transaction
  // as receipt verification. Delivery is at-least-once; consumers dedupe by
  // (tenant,actor,state_name,op_id,ordinal). No external delivery ACK is implied.
  readCommandOutbox({tenantId,actor,stateName,opId,epoch,commandBytes}={}) {
    if(tenantId!==this.tenantId)fail('WRONG_TENANT');
    if(![actor,stateName,opId].every(ident)||!uint(epoch)||epoch<1||
       !Buffer.isBuffer(commandBytes)||commandBytes.length>this.maxPayloadBytes)
      fail('INVALID_COMMAND_PROOF');
    this.db.exec('BEGIN');
    try{
      if(this.getFence.get(tenantId,actor)?.epoch!==epoch)fail('STALE_EPOCH');
      const proof=this.#commandProof(tenantId,actor,stateName,opId,hash_bytes(commandBytes));
      if(!proof){this.db.exec('COMMIT');return null;}
      const rows=this.#outboxProof(tenantId,actor,stateName,opId).messages.map((payload,ordinal)=>({ordinal,payload}));
      this.db.exec('COMMIT');return rows;
    }catch(err){try{this.db.exec('ROLLBACK');}catch{}throw err;}
  }
  // Trusted host/control-plane APIs, never unmediated guest calls.
  bindDeliveryConsumer(x) {return this.#delivery.bindConsumer(x)}
  discoverOutbox(x) {return this.#delivery.discover(x)}
  claimDelivery(x) {return this.#delivery.claim(x)}
  completeDelivery(x) {return this.#delivery.complete(x)}
  readProjection(x) {return this.#delivery.readProjection(x)}
  advanceProjection(x) {return this.#delivery.advanceProjection(x)}
  #readCommandProof(tenantId,actor,stateName,opId,epoch,commandHash,attempt=null) {
    this.db.exec('BEGIN');
    try {
      if(this.getFence.get(tenantId,actor)?.epoch!==epoch)fail('STALE_EPOCH');
      const proof=this.#commandProof(tenantId,actor,stateName,opId,commandHash,attempt);
      this.db.exec('COMMIT');
      return proof;
    } catch(err) {
      try{this.db.exec('ROLLBACK');}catch{}
      throw err;
    }
  }
  // Called only under BEGIN IMMEDIATE. Include earlier writes in the same
  // batch in this SQLite connection's transactional view. Snapshots reset
  // the replay suffix but do not erase historic command identity.
  #fitsReplay(tenantId,actor,stateName,newCount,newBytes) {
    if(!uint(newCount) || !uint(newBytes) || newCount<1 ||
       newCount>10000 || newBytes>16777216)return false;
    const snapshot=this.getReplaySnapshot.get(tenantId,actor,stateName);
    const head=this.getHead.get(tenantId,actor,stateName)?.version??0;
    const indexed=this.#indexedCheckpoint(tenantId,actor,stateName,head);
    const checkpoint=indexed?.version??snapshot?.version??0;
    if(!uint(checkpoint) || !uint(head) || checkpoint>head)
      fail('INVALID_ACTOR_SNAPSHOT');
    if(snapshot)this.#verifySnapshot(tenantId,actor,stateName,snapshot);
    const usage=this.getReplayUsage.get(tenantId,actor,stateName,checkpoint);
    if(!uint(usage.event_count)||!uint(usage.bytes))fail('INVALID_ACTOR_JOURNAL');
    // A missing stream row must not create imaginary replay capacity.
    // These comparisons are O(1) after the indexed COUNT/MIN/MAX scan
    // and enforce the contiguous version range without loading BLOB bytes.
    if(usage.event_count!==head-checkpoint ||
       (usage.event_count>0 &&
        (usage.first_version!==checkpoint+1 || usage.last_version!==head)) ||
       (usage.event_count===0 && head!==checkpoint))
      fail('INCOMPLETE_ACTOR_JOURNAL');
    return usage.event_count<=10000-newCount &&
      usage.bytes<=16777216-newBytes;
  }
  flush() {
    let bytes=0,count=0,rows=0;
    while(count<this.queue.length) {
      const e=this.queue[count].e;
      const needed=e.kind==='command'?e.events.length+e.outboxMessages.length:1;
      const size=e.kind==='command'?e.batchBytes:e.payload.length;
      if(rows+needed>this.maxBatchEntries || bytes+size>this.maxBatchBytes)break;
      rows+=needed;bytes+=size;count++;
    }
    if (count === 0) return [];
    const batch=this.queue.slice(0,count), results=[];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const {e,hash} of batch) {
        const {tenantId:t,actor:a,stateName:s,opId:o}=e;
        if (this.getFence.get(t,a)?.epoch !== e.epoch) {
          results.push({opId:o,status:'rejected',durable:false,code:'STALE_EPOCH'}); continue;
        }
        if(e.kind==='command') {
          const old=this.getCommand.get(t,a,s,o);
          if(old) {
            if(old.command_hash!==e.commandHash)
              results.push({opId:o,status:'rejected',durable:false,code:'OP_ID_CONFLICT'});
            else {
              try { results.push(this.#commandProof(t,a,s,o,e.commandHash,e)); }
              catch(err) {
                if(!(err instanceof AdmissionError) || err.code!=='OP_ID_CONFLICT')throw err;
                results.push({opId:o,status:'rejected',durable:false,code:'OP_ID_CONFLICT'});
              }
            }
            continue;
          }
          if(this.getOp.get(t,a,s,o)) {
            results.push({opId:o,status:'rejected',durable:false,code:'OP_ID_CONFLICT'});continue;
          }
          const version=this.getHead.get(t,a,s)?.version??0;
          if(version!==e.expectedVersion) {
            results.push({opId:o,status:'rejected',durable:false,code:'VERSION_CONFLICT'});continue;
          }
          if(e.events.length>Number.MAX_SAFE_INTEGER-version) {
            results.push({opId:o,status:'rejected',durable:false,code:'VERSION_EXHAUSTED'});continue;
          }
          if(!this.#fitsReplay(t,a,s,e.events.length,e.eventBytes)) {
            results.push({opId:o,status:'rejected',durable:false,code:'REPLAY_LIMIT_EXCEEDED'});continue;
          }
          for(let i=0;i<e.events.length;i++)
            writeOne(this.putEvent.run(t,a,s,version+i+1,e.schemaVersion,o,e.events[i]));
          const next=version+e.events.length;
          // Legacy snapshots consume a revision without an original domain event.
          // Never label their truncated history as a verified full event chain.
          const chain=!this.getLegacySnapshot.get(t,a,s)
            ?this.#chain.append([t,a,s],version,e.events.map((payload,i)=>({version:version+i+1,schemaVersion:e.schemaVersion,opId:o,payload})))
            :null;
          writeOne(this.putHead.run(t,a,s,next));
          writeOne(this.putCommand.run(t,a,s,o,e.commandHash,version+1,next,e.events.length,
            e.eventsDigest,e.resultDigest,e.resultBytes));
          writeOne(this.putOutboxBatch.run(t,a,s,o,e.outboxMessages.length,e.outboxDigest));
          for(let i=0;i<e.outboxMessages.length;i++)
            writeOne(this.putOutboxMessage.run(t,a,s,o,i,e.outboxMessages[i]));
          if(this.getFence.get(t,a)?.epoch!==e.epoch||this.getHead.get(t,a,s)?.version!==next)fail('DURABLE_WRITE_MISMATCH');
          const written=this.#commandProof(t,a,s,o,e.commandHash,e);
          if(!written||written.firstVersion!==version+1||written.version!==next||written.eventCount!==e.events.length||!written.resultBytes.equals(e.resultBytes))fail('DURABLE_WRITE_MISMATCH');
          if(chain)this.#chain.verify([t,a,s],chain);
          results.push({opId:o,status:'committed',durable:true,duplicate:false,
            firstVersion:version+1,version:next,eventCount:e.events.length,
            resultBytes:Buffer.from(e.resultBytes)});
          continue;
        }
        if(this.getCommand.get(t,a,s,o)) {
          results.push({opId:o,status:'rejected',durable:false,code:'OP_ID_CONFLICT'});continue;
        }
        const prior=this.getOp.get(t,a,s,o);
        if (prior) {
          if(uint(prior.origin_epoch) && prior.origin_epoch>=1 &&
             prior.origin_epoch<=e.epoch &&
             prior.digest===digest({...e,epoch:prior.origin_epoch}))
            results.push(this.#legacyProof(e,prior));
          else
            results.push({opId:o,status:'rejected',durable:false,code:'OP_ID_CONFLICT'});
          continue;
        }
        const version=this.getHead.get(t,a,s)?.version??0;
        if (version!==e.expectedVersion) {
          results.push({opId:o,status:'rejected',durable:false,code:'VERSION_CONFLICT'}); continue;
        }
        if (version===Number.MAX_SAFE_INTEGER) {
          results.push({opId:o,status:'rejected',durable:false,code:'VERSION_EXHAUSTED'}); continue;
        }
        if(e.kind==='event' && !this.#fitsReplay(t,a,s,1,e.payload.length)) {
          results.push({opId:o,status:'rejected',durable:false,code:'REPLAY_LIMIT_EXCEEDED'});continue;
        }
        if(e.kind==='snapshot') {
          if(this.getCheckpoint.get(t,a,s))fail('AMBIGUOUS_SNAPSHOT');
          // Checkpoint publication must NOT launder missing/corrupted
          // historical events into a healthy new replay suffix. Verify
          // the FULL current tail and operation receipts inside this same
          // BEGIN IMMEDIATE transaction before persisting the barrier.
          const verified=this.#readState(t,a,s);
          if(verified.version!==version)fail('INCOMPLETE_ACTOR_JOURNAL');
        }
        const next=version+1;
        if(e.kind==='snapshot')this.#chain.invalidate([t,a,s]);
        else if(!this.getLegacySnapshot.get(t,a,s))
          this.#chain.append([t,a,s],version,[{version:next,schemaVersion:e.schemaVersion,opId:o,payload:e.payload}]);
        this.putHead.run(t,a,s,next);
        if (e.kind==='snapshot') this.putSnapshot.run(t,a,s,next,e.schemaVersion,e.payload,hash_bytes(e.payload),hash);
        else this.putEvent.run(t,a,s,next,e.schemaVersion,o,e.payload);
        this.putOp.run(t,a,s,o,hash,next,e.kind,hash_bytes(e.payload),e.epoch);
        results.push({opId:o,status:'committed',durable:true,duplicate:false,version:next});
      }
      this.db.exec('COMMIT');
    } catch (e) {
      // Unknown COMMIT outcomes must be resolved by op_id on retry.
      try { this.db.exec('ROLLBACK'); } catch {}
      throw new AdmissionError('OUTCOME_UNKNOWN');
    }
    this.queue.splice(0,count);
    for (const {k,charge} of batch) { this.pending.delete(k); this.queuedBytes -= charge; }
    return results;
  }
  // Trusted host-only commit witness: never treat a caller-supplied ACK as storage proof.
  // An operation's persisted digest, epoch and version must match the original queued bytes.
  verifyCommit(e) {
    const {tenantId,actor,stateName,opId,epoch,expectedVersion,kind,schemaVersion,payload} = e ?? {};
    if (tenantId !== this.tenantId) fail('WRONG_TENANT');
    if (![actor,stateName,opId].every(ident) || !uint(epoch) || epoch < 1 ||
        !uint(expectedVersion) || !uint(schemaVersion) || schemaVersion < 1 ||
        !['snapshot','event'].includes(kind) || !Buffer.isBuffer(payload))
      fail('INVALID_COMMIT_PROOF');
    this.db.exec('BEGIN');
    try {
      if (this.getFence.get(tenantId,actor)?.epoch !== epoch) fail('STALE_EPOCH');
      const op=this.getOp.get(tenantId,actor,stateName,opId);
      if(!op) {
        this.db.exec('COMMIT');
        return null;
      }
      if (!uint(op.origin_epoch) || op.origin_epoch<1 ||
          op.origin_epoch>epoch ||
          op.digest !== digest({...e,epoch:op.origin_epoch}) ||
          op.kind !== kind || op.version !== expectedVersion+1)
        fail('COMMIT_MISMATCH');
      const proof=this.#legacyProof(e,op);
      this.db.exec('COMMIT');
      return {opId,status:'committed',durable:true,version:proof.version};
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }
  // Trusted-host checkpoint from already verified actor state. All-or-none
  // provider CAS, checkpoint and pruning. The digest detects accidental
  // corruption; it does not authenticate a compromised database writer.
  checkpointAndCompact(input) {
    const {tenantId,actor,stateName,epoch,expectedVersion,schemaVersion=1,payload,replay}=input??{};
    if(tenantId!==this.tenantId)fail('WRONG_TENANT');
    if(!ident(actor)||!ident(stateName)||!uint(epoch)||epoch<1||
       !uint(expectedVersion)||expectedVersion<1||!uint(schemaVersion)||
       schemaVersion<1||!Buffer.isBuffer(payload))fail('INVALID_CHECKPOINT');
    if(payload.length>1048576||payload.length>this.maxPayloadBytes)fail('PAYLOAD_TOO_LARGE');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if(this.getFence.get(tenantId,actor)?.epoch!==epoch)fail('STALE_EPOCH');
      const head=this.getHead.get(tenantId,actor,stateName)?.version??0;
      if(head!==expectedVersion)fail('VERSION_CONFLICT');
      if(this.getLegacySnapshot.get(tenantId,actor,stateName))
        fail('LEGACY_SNAPSHOT_PRESENT');
      const old=this.#indexedCheckpoint(tenantId,actor,stateName,head);
      let from=0;
      if(old) {
        this.verifyCheckpointIndex(tenantId,actor,stateName,old);
        const owned=Buffer.from(old.payload);
        if(!uint(old.version)||old.version<1||old.version>head||
           !uint(old.schema_version)||old.schema_version<1||
           old.digest!==checkpoint_hash({tenantId,actor,stateName,version:old.version,
             schemaVersion:old.schema_version,payload:owned}))fail('CORRUPT_CHECKPOINT');
        if(old.schema_version!==schemaVersion)fail('SCHEMA_MIGRATION_REQUIRED');
        if(old.version===expectedVersion) {
          if(!owned.equals(payload))fail('CHECKPOINT_CONFLICT');
          this.#verifyFullReplay(tenantId,actor,stateName,this.#readState(tenantId,actor,stateName),replay,payload);
          this.db.exec('COMMIT');
          return {status:'committed',durable:true,duplicate:true,
            version:expectedVersion,prunedEvents:0};
        }
        from=old.version;
      }
      // Iterate instead of materializing unbounded journal rows.
      let count=0;
      for(const entry of this.readCheckpointEvents.iterate(tenantId,actor,stateName,from,expectedVersion)) {
        count++;
        if(count>this.maxReplayEvents)fail('REPLAY_LIMIT_EXCEEDED');
        if(entry.version!==from+count)fail('JOURNAL_GAP');
        if(entry.schema_version!==schemaVersion)fail('SCHEMA_MIGRATION_REQUIRED');
        const cmd=this.getCommand.get(tenantId,actor,stateName,entry.op_id);
        if(!cmd||entry.version<cmd.first_version||entry.version>cmd.last_version||
           !uint(cmd.event_count)||cmd.event_count<1||
           cmd.last_version-cmd.first_version+1!==cmd.event_count)
          fail('UNINDEXED_JOURNAL');
      }
      if(count!==expectedVersion-from)fail('JOURNAL_GAP');
      // Verify every current event and original receipt before moving the prefix.
      // This prevents a corrupt tail from being laundered into a checkpoint.
      const loaded=this.#readState(tenantId,actor,stateName);
      if(loaded.version!==expectedVersion)fail('JOURNAL_GAP');
      const index=this.commandIndexDigest(tenantId,actor,stateName,expectedVersion);
      const verified=this.#verifyFullReplay(tenantId,actor,stateName,loaded,replay,payload);
      // Compute the expected archive from the verified history BEFORE any writes.
      // Do not certify the result of a trigger-rewritten copy as its own oracle.
      const archiveDigest=this.#archiveDigestWithTail(tenantId,actor,stateName,expectedVersion,loaded.events);
      writeOne(this.putCheckpoint.run(tenantId,actor,stateName,expectedVersion,schemaVersion,
        Buffer.from(payload),checkpoint_hash({tenantId,actor,stateName,
          version:expectedVersion,schemaVersion,payload})));
      writeOne(this.putCheckpointManifest.run(tenantId,actor,stateName,expectedVersion,
        index.commandCount,index.commandDigest));
      // Archive and checkpoint publication share the same SQLite transaction.
      // Old checkpoints without an archive manifest fail closed; no silent backfill.
      const archived=this.archiveCheckpointEvents.run(tenantId,actor,stateName,expectedVersion);
      if(archived.changes!==count)fail('JOURNAL_GAP');
      writeOne(this.putArchiveManifest.run(tenantId,actor,stateName,expectedVersion,archiveDigest));
      const pruned=this.pruneCheckpointEvents.run(tenantId,actor,stateName,expectedVersion);
      if(pruned.changes!==count)fail('JOURNAL_GAP');
      // Certify the exact published checkpoint, index and archive in this transaction.
      // No second reducer invocation is necessary.
      if(this.getFence.get(tenantId,actor)?.epoch!==epoch||
         this.getHead.get(tenantId,actor,stateName)?.version!==expectedVersion)fail('DURABLE_WRITE_MISMATCH');
      const published=this.#indexedCheckpoint(tenantId,actor,stateName,expectedVersion);
      const manifest=this.getCheckpointManifest.get(tenantId,actor,stateName);
      if(!published||published.version!==expectedVersion||published.schema_version!==schemaVersion||
         !Buffer.from(published.payload).equals(payload)||
         manifest.command_count!==index.commandCount||manifest.command_digest!==index.commandDigest||
         this.getArchiveManifest.get(tenantId,actor,stateName)?.digest!==archiveDigest||
         this.db.prepare('SELECT 1 FROM events WHERE tenant=? AND actor=? AND state_name=? LIMIT 1').get(tenantId,actor,stateName))
        fail('DURABLE_WRITE_MISMATCH');
      this.#chain.verify([tenantId,actor,stateName],verified);
      this.db.exec('COMMIT');
      return {status:'committed',durable:true,duplicate:false,
        version:expectedVersion,prunedEvents:count};
    } catch(e) {
      try{this.db.exec('ROLLBACK');}catch{}
      if(e instanceof AdmissionError)throw e;
      fail('OUTCOME_UNKNOWN');
    }
  }
  // The full historical audit is deliberately bounded and host-only.
  // A caller-supplied external anchor must be authenticated out of band.
  #verifyFullReplay(tenantId,actor,stateName,loaded,replay,candidate=null) {
    if(!replay||typeof replay.reduce!=='function'||!Buffer.isBuffer(replay.initial))
      fail('REPLAY_VERIFIER_REQUIRED');
    if(loaded.snapshot&&loaded.snapshot.provenance!=='command_checkpoint_v1')
      fail('LEGACY_SNAPSHOT_PRESENT');
    const self=this;
    function* history(){
      for(const row of self.readArchive.iterate(tenantId,actor,stateName)){
        if(!uint(row.bytes)||row.bytes>1048576||!(row.payload instanceof Uint8Array)||row.payload.byteLength!==row.bytes)
          fail('CORRUPT_EVENT_ARCHIVE');
        yield {version:row.version,schemaVersion:row.schema_version,opId:row.op_id,payload:Buffer.from(row.payload)};
      }
      yield* loaded.events;
    }
    let verified;
    try {
      verified=replayAndDigest({scope:[tenantId,actor,stateName],events:history(),
        initial:replay.initial,reduce:replay.reduce,version:loaded.version,
        schemaVersion:replay.schemaVersion,checkpoint:loaded.snapshot});
      this.#chain.verify([tenantId,actor,stateName],verified);
      if(candidate&&!verified.state.equals(candidate))fail('CHECKPOINT_REPLAY_MISMATCH');
      if(replay.anchor!==undefined)verifyAnchor(verified,replay.anchor);
    }catch(e){if(e instanceof AdmissionError)throw e;fail('REPLAY_VERIFICATION_FAILED:'+String(e.message).slice(0,128));}
    return verified;
  }
  auditReplay({tenantId,actor,stateName,epoch,replay}={}){
    if(tenantId!==this.tenantId)fail('WRONG_TENANT');
    if(!ident(actor)||!ident(stateName)||!uint(epoch)||epoch<1)fail('INVALID_READ');
    this.db.exec('BEGIN');
    try{
      if(this.getFence.get(tenantId,actor)?.epoch!==epoch)fail('STALE_EPOCH');
      const result=this.#verifyFullReplay(tenantId,actor,stateName,this.#readState(tenantId,actor,stateName),replay);
      this.db.exec('COMMIT');return result;
    }catch(e){try{this.db.exec('ROLLBACK')}catch{}throw e;}
  }
  // Fencing and the journal must be read under ONE SQLite snapshot.
  // BEGIN (deferred) pins an MVCC snapshot at the initial fence SELECT, so
  // another connection cannot swap generations halfway through replay.
  loadFenced({tenantId,actor,stateName,epoch,replay}={}) {
    if (tenantId !== this.tenantId) fail('WRONG_TENANT');
    if (!ident(actor) || !ident(stateName) || !uint(epoch) || epoch < 1)
      fail('INVALID_READ');
    this.db.exec('BEGIN');
    try {
      if (this.getFence.get(tenantId,actor)?.epoch !== epoch) fail('STALE_EPOCH');
      const loaded = this.#readState(tenantId,actor,stateName);
      if(replay&&loaded.snapshot?.provenance==='command_checkpoint_v1')this.#verifyFullReplay(tenantId,actor,stateName,loaded,replay);
      this.db.exec('COMMIT');
      return loaded;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }
  // Host inspection only: never expose unfenced load() to actor guest code.
  load({tenantId,actor,stateName}={}) {
    if (tenantId !== this.tenantId) fail('WRONG_TENANT');
    if (![actor,stateName].every(ident)) fail('INVALID_READ');
    this.db.exec('BEGIN');
    try {
      const loaded = this.#readState(tenantId,actor,stateName);
      this.db.exec('COMMIT');
      return loaded;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }
  #readState(tenantId,actor,stateName) {
    const head = this.getHead.get(tenantId,actor,stateName)?.version ?? 0;
    if (!uint(head)) fail('INCOMPLETE_ACTOR_JOURNAL');
    const saved = this.db.prepare(
      'SELECT version,schema_version,length(payload) AS bytes,' +
      'CASE WHEN typeof(payload)=\'blob\' THEN coalesce(substr(payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload,payload_hash,operation_digest FROM snapshots ' +
      'WHERE tenant=? AND actor=? AND state_name=?'
    ).get(tenantId,actor,stateName);
    let snapshot=null, since=0;
    const indexed=this.#indexedCheckpoint(tenantId,actor,stateName,head);
    if(indexed){
      since=indexed.version;
      snapshot={version:since,schemaVersion:indexed.schema_version,payload:Buffer.from(indexed.payload),provenance:'command_checkpoint_v1',verifiedCommandIndex:true};
    } else if (saved) {
      if (!uint(saved.version) || saved.version < 1 || saved.version > head ||
          !uint(saved.schema_version) || saved.schema_version < 1 ||
          !uint(saved.bytes) || saved.bytes > 1048576 ||
          !(saved.payload instanceof Uint8Array) ||
          saved.payload.byteLength !== saved.bytes) fail('INVALID_ACTOR_SNAPSHOT');
      since=this.#verifySnapshot(tenantId,actor,stateName,saved);
      snapshot={version:saved.version,schemaVersion:saved.schema_version,
        payload:Buffer.from(saved.payload)};
    }
    if (head - since > this.maxReplayEvents) fail(this.maxReplayEvents<10000?'REPLAY_LIMIT_EXCEEDED':'ACTOR_JOURNAL_REPLAY_LIMIT');
    // LEFT JOIN both legacy single-event operations AND the newer logical
    // multi-event command index. Multiple events may share a command opId.
    // A replay event without either committed proof is corruption, not state.
    const events=[],commandProofs=new Map();
    let expected=since+1, aggregateBytes=0;
    const rows=this.db.prepare(
      'SELECT e.version,e.schema_version,e.op_id,length(e.payload) AS bytes,' +
      'CASE WHEN typeof(e.payload)=\'blob\' THEN coalesce(substr(e.payload,1,1048577),zeroblob(0)) ELSE NULL END AS payload,' +
      'o.version AS legacy_version,o.kind AS legacy_kind,' +
      'o.payload_hash AS legacy_payload_hash,' +
      'o.origin_epoch AS legacy_epoch,o.digest AS legacy_digest,' +
      'c.first_version AS command_first,c.last_version AS command_last,' +
      'c.event_count AS command_count,c.command_hash AS command_hash ' +
      'FROM events e LEFT JOIN operations o ON ' +
      'o.tenant=e.tenant AND o.actor=e.actor AND o.state_name=e.state_name ' +
      'AND o.op_id=e.op_id ' +
      'LEFT JOIN command_commits c ON ' +
      'c.tenant=e.tenant AND c.actor=e.actor AND c.state_name=e.state_name ' +
      'AND c.op_id=e.op_id ' +
      'WHERE e.tenant=? AND e.actor=? AND e.state_name=? AND e.version>? ' +
      'ORDER BY e.version ASC'
    );
    for (const event of rows.iterate(tenantId,actor,stateName,since)) {
      if (event.version !== expected) fail('JOURNAL_GAP');
      if (!ident(event.op_id)) fail('INCOMPLETE_OPERATION_LEDGER');
      const legacy=(event.legacy_version===event.version &&
                    event.legacy_kind==='event' && event.command_first===null);
      const command=(uint(event.command_first) && event.command_first>=1 &&
                     uint(event.command_last) && uint(event.command_count) &&
                     event.command_count>=1 &&
                     event.command_last-event.command_first+1===event.command_count &&
                     event.command_first<=event.version &&
                     event.version<=event.command_last && event.legacy_version===null);
      if(indexed && !command)fail('UNINDEXED_JOURNAL');
      if (!legacy && !command) fail('INCOMPLETE_OPERATION_LEDGER');
      if(command) {
        if(!ident(event.command_hash) || 
           (event.command_first<=since && event.command_last>since))
          fail('INCOMPLETE_OPERATION_LEDGER');
        commandProofs.set(event.op_id,event.command_hash);
      }
      if (!uint(event.schema_version) || event.schema_version < 1 ||
          !uint(event.bytes) || event.bytes>1048576 ||
          event.bytes>16777216-aggregateBytes ||
          !(event.payload instanceof Uint8Array) ||
          event.payload.byteLength!==event.bytes) fail('INVALID_ACTOR_EVENT');
      if(legacy) {
        if(typeof event.legacy_payload_hash!=='string' ||
           !/^[0-9a-f]{64}$/.test(event.legacy_payload_hash))
          fail('UNVERIFIED_LEGACY_EVENT');
        if(hash_bytes(Buffer.from(event.payload))!==event.legacy_payload_hash)
          fail('CORRUPT_LEGACY_EVENT');
        if(!uint(event.legacy_epoch) || event.legacy_epoch<1 ||
           typeof event.legacy_digest!=='string' ||
           !/^[0-9a-f]{64}$/.test(event.legacy_digest))
          fail('UNVERIFIED_LEGACY_EVENT');
        if(digest({tenantId,actor,stateName,opId:event.op_id,
           epoch:event.legacy_epoch,expectedVersion:event.version-1,
           kind:'event',schemaVersion:event.schema_version,
           payload:Buffer.from(event.payload)})!==event.legacy_digest)
          fail('CORRUPT_LEGACY_EVENT');
      }
      if (events.length>=10000) fail('ACTOR_JOURNAL_REPLAY_LIMIT');
      aggregateBytes+=event.bytes;
      events.push({version:event.version,schemaVersion:event.schema_version,
        opId:event.op_id,payload:Buffer.from(event.payload)});
      expected++;
    }
    if (expected !== head+1) fail('JOURNAL_GAP');
    // Verify each persisted logical command against original event payload
    // digest; tampered but syntactically valid JSON must not alter replay.
    for(const [opId,commandHash] of commandProofs) {
      if(!this.#commandProof(tenantId,actor,stateName,opId,commandHash))
        fail('INCOMPLETE_COMMAND_JOURNAL');
    }
    return {version:head,snapshot,events};
  }
  close() { this.db.close(); }
}
