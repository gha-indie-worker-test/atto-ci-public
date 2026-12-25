// Issue #257: transactional IndexedDB adapter and experimental cutover.
import {STORAGE_KEY,STORAGE_AUTHORITY_KEY,withProgramStorageLock} from './saved-programs.js';
// One readwrite transaction owns every mutation; success follows oncomplete.
const MAX_RAW = 1048576, MAX_SOURCE = 65536, MAX_PROGRAMS = 30;
const STORE = 'library', KEY = 'current', DRAFT_KEY = 'draft-checkpoints';
const encoder = new TextEncoder();
const invalid = () => new Error('Invalid program library');
function validName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 64 &&
    name === name.trim() && !/[\u0000-\u001f\u007f]/.test(name);
}
function validEntry(p) {
  return p && typeof p === 'object' && !Array.isArray(p) && validName(p.name) &&
    typeof p.source === 'string' && p.source.length <= MAX_SOURCE &&
    encoder.encode(p.source).length <= MAX_SOURCE &&
    Number.isSafeInteger(p.updatedAt) && p.updatedAt >= 0;
}
function validate(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_RAW) throw invalid();
  const entries = JSON.parse(raw);
  if (!Array.isArray(entries) || entries.length > MAX_PROGRAMS) throw invalid();
  const names = new Set();
  for (const p of entries) {
    if (!validEntry(p) || names.has(p.name)) throw invalid();
    names.add(p.name);
  }
  return entries.map(({name,source,updatedAt}) => ({name,source,updatedAt}));
}
function migrationEpoch(record) {
  const epoch = record.legacyEpoch === undefined ? 0 : record.legacyEpoch;
  if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch > record.revision) throw invalid();
  return epoch;
}
function snapshot(record) {
  if (!record || !Number.isSafeInteger(record.revision) || record.revision < 0 ||
      typeof record.legacy !== 'string' || !/^[a-f0-9]{64}$/.test(record.legacy)) throw invalid();
  migrationEpoch(record);
  if(record.cutoverId!==undefined&&!validDraftId(record.cutoverId))throw invalid();
  return {revision:record.revision,programs:validate(record.raw)};
}
// Draft checkpoints are independent of saved-program revisions. Recovery never
// changes the library, and there is no implicit eviction or automatic restore.
const MAX_DRAFTS = 8;
function validDraftId(id) {
  return typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
}
function captureDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const {id,name,source,updatedAt} = value;
  // Preserve intermediate names, including empty and whitespace-only values.
  if (!validDraftId(id) || typeof name !== 'string' || name.length > 128 ||
      typeof source !== 'string' || source.length > MAX_SOURCE ||
      encoder.encode(source).length > MAX_SOURCE ||
      !Number.isSafeInteger(updatedAt) || updatedAt < 0) throw invalid();
  return {id,name,source,updatedAt};
}
export function readDraftSnapshot(record) {
  if (record === undefined) return {revision:0,drafts:[]};
  if (!record || !Number.isSafeInteger(record.revision) || record.revision < 0 ||
      !Array.isArray(record.drafts) || record.drafts.length > MAX_DRAFTS) throw invalid();
  const drafts=Array.from(record.drafts,captureDraft), ids=new Set(drafts.map(d=>d.id));
  if (ids.size !== drafts.length) throw invalid();
  return {revision:record.revision,drafts};
}
export function planDraftMutation(record,operation,expectedRevision) {
  const state=readDraftSnapshot(record);
  if (expectedRevision !== state.revision) throw new Error('Draft checkpoint revision conflict');
  if (state.revision === Number.MAX_SAFE_INTEGER) throw new Error('Draft checkpoint revision exhausted');
  if (!operation || !['checkpoint','discard'].includes(operation.kind)) throw invalid();
  const draft=operation.kind==='checkpoint'?captureDraft(operation.draft):null;
  const id=draft?.id ?? operation.id;
  if (!validDraftId(id)) throw invalid();
  const exists=state.drafts.some(d=>d.id===id);
  if (draft===null && !exists) throw new Error('Draft checkpoint not found');
  if (draft!==null && !exists && state.drafts.length===MAX_DRAFTS)
    throw new Error('Draft checkpoint capacity reached; explicitly discard one first');
  const remaining=state.drafts.filter(d=>d.id!==id);
  return {revision:state.revision+1,drafts:draft===null?remaining:[draft,...remaining]};
}
// Pure planning is intentionally separate from durable commit so its transition
// relation can be compared to a serial oracle without a browser.
const conflict = () => new Error('Program library revision conflict');
// A multipart restore is one ordered batch, never a sequence of commits.
// Bound all input before parsing and reject duplicate names across files.
export function decodeLibraryBackupParts(parts) {
  if (!Array.isArray(parts) || parts.length===0 || parts.length>MAX_PROGRAMS) throw invalid();
  const programs=[],names=new Set();
  let totalBytes=0;
  for(const part of parts) {
    if(typeof part!=='string' || part.length>524288) throw invalid();
    const bytes=encoder.encode(part).length;
    totalBytes+=bytes;
    if(bytes>524288 || totalBytes>4*MAX_RAW) throw invalid();
    const decoded=captureOperation({kind:'import',backup:part}).programs;
    if(parts.length>1 && !decoded.length) throw invalid();
    for(const program of decoded) {
      if(names.has(program.name) || programs.length===MAX_PROGRAMS) throw invalid();
      names.add(program.name);
      programs.push(program);
    }
  }
  return validate(JSON.stringify(programs));
}
export function captureOperation(operation) {
  if (!operation || typeof operation !== 'object') throw invalid();
  const {kind,name,source,updatedAt,newName,backup,onConflict='reject'} = operation;
  if (kind === 'importParts') {
    if (!['reject','keep','replace'].includes(onConflict)) throw invalid();
    return {kind:'import',programs:decodeLibraryBackupParts(operation.parts),onConflict};
  }
  if (kind === 'import') {
    if (!['reject','keep','replace'].includes(onConflict) ||
        typeof backup !== 'string' || backup.length > 524288 ||
        encoder.encode(backup).length > 524288) throw invalid();
    const data = JSON.parse(backup);
    if (!data || data.format !== 'atto.playground.programs.v1' ||
        !Array.isArray(data.programs)) throw invalid();
    const programs = validate(JSON.stringify(data.programs));
    return {kind,programs,onConflict};
  }
  if (!['create','replace','delete','rename'].includes(kind) || !validName(name))
    throw invalid();
  if (kind === 'rename') {
    if (!validName(newName) || name === newName ||
        !Number.isSafeInteger(updatedAt) || updatedAt < 0) throw invalid();
  } else if (kind !== 'delete' && !validEntry({name,source,updatedAt})) throw invalid();
  return {kind,name,source,updatedAt,newName};
}
export function planMutation(record,operation,expectedRevision) {
  const {revision,programs} = snapshot(record);
  const {kind,name,source,updatedAt,newName} = operation;
  if (revision === Number.MAX_SAFE_INTEGER) throw new Error('Program library revision exhausted');
  if (kind !== 'create' && expectedRevision !== revision) throw conflict();
  let next;
  if (kind === 'import') {
    const existingNames = new Set(programs.map(p=>p.name));
    const incoming = operation.programs;
    if (operation.onConflict === 'reject' && incoming.some(p=>existingNames.has(p.name)))
      throw conflict();
    const admitted = operation.onConflict === 'keep'
      ? incoming.filter(p=>!existingNames.has(p.name)) : incoming;
    const incomingNames = new Set(admitted.map(p=>p.name));
    next = [...admitted,...programs.filter(p=>!incomingNames.has(p.name))];
  } else {
    const old = programs.find(p=>p.name===name);
    if (kind === 'create' ? old !== undefined : old === undefined) throw conflict();
    if (kind === 'rename' && programs.some(p=>p.name===newName)) throw conflict();
    const remaining = programs.filter(p=>p.name!==name);
    next = kind === 'delete' ? remaining :
      kind === 'rename' ? [{name:newName,source:old.source,updatedAt},...remaining] :
      [{name,source,updatedAt},...remaining];
  }
  const raw = JSON.stringify(next);
  validate(raw);
  return {revision:revision+1,raw,legacy:record.legacy,legacyEpoch:migrationEpoch(record),
    ...(record.cutoverId?{cutoverId:record.cutoverId}:{})};
}
// Recovery merges a newly observed legacy snapshot into the database only
// after an explicit revision and previous-fingerprint confirmation.
export function planLegacyRecovery(record,programs,fingerprint,recovery) {
  snapshot(record);
  if (!recovery || !['reject','keep','replace'].includes(recovery.onConflict) ||
      typeof fingerprint!=='string' || !/^[a-f0-9]{64}$/.test(fingerprint)) throw invalid();
  if (record.legacy!==recovery.expectedLegacy || record.legacy===fingerprint)
    throw new Error('Legacy recovery fingerprint conflict');
  const incoming=validate(JSON.stringify(programs));
  const next=planMutation(record,{kind:'import',programs:incoming,onConflict:recovery.onConflict},
    recovery.expectedRevision);
  return {...next,legacy:fingerprint,legacyEpoch:next.revision};
}
function legacyDivergence(record) {
  const error=new Error('Legacy program library changed; explicit recovery required');
  error.recovery={...snapshot(record),expectedLegacy:record.legacy};
  return error;
}
// Portable export is a read-only snapshot. A large valid library may require
// multiple selected backups; never truncate or silently omit a requested name.
export function encodeLibraryBackup(record,selection) {
  const {programs} = snapshot(record);
  let selected = programs;
  if (selection !== undefined) {
    if (!Array.isArray(selection) || selection.length > MAX_PROGRAMS ||
        selection.some(name=>!validName(name)) || new Set(selection).size!==selection.length)
      throw invalid();
    const names = new Set(selection);
    selected = programs.filter(p=>names.has(p.name));
    if (selected.length!==names.size) throw new Error('Selected saved program not found');
  }
  const backup = JSON.stringify({format:'atto.playground.programs.v1',programs:selected},null,2)+'\n';
  if (encoder.encode(backup).length>524288)
    throw new Error('Backup exceeds 512 KiB; select fewer or smaller programs');
  return backup;
}
// Export every saved program from one snapshot as ordinary portable backups.
// Contiguous parts preserve source order; no partial result is returned on error.
// Each part is independently readable by the existing backup importer.
export function encodeLibraryBackupParts(record) {
  const {revision,programs}=snapshot(record);
  const parts=[];
  let batch=[];
  const encode=entries=>JSON.stringify({format:'atto.playground.programs.v1',programs:entries},null,2)+'\n';
  for(const program of programs){
    const candidate=[...batch,program];
    if(encoder.encode(encode(candidate)).length<=524288){
      batch=candidate;
    } else {
      if(!batch.length)throw new Error('Program exceeds portable backup limit');
      parts.push(encode(batch));
      batch=[program];
      if(encoder.encode(encode(batch)).length>524288)throw new Error('Program exceeds portable backup limit');
    }
  }
  if(batch.length||!parts.length)parts.push(encode(batch));
  return {revision,parts};
}
// A manifest binds the exact ordered portable files, not their origin or
// authorship. Hash before entering the IndexedDB write transaction.
const BUNDLE_FORMAT='atto.playground.backup-bundle.v1';
async function backupPartDigest(part) {
  const bytes=encoder.encode(part);
  if(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)!==part)throw invalid();
  return {bytes:bytes.length,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('')};
}
export async function createBackupManifest(revision,parts) {
  if(!Number.isSafeInteger(revision)||revision<0)throw invalid();
  if(!Array.isArray(parts)||parts.length>MAX_PROGRAMS)throw invalid();
  const captured=[...parts];
  const programs=decodeLibraryBackupParts(captured);
  const entries=await Promise.all(captured.map(backupPartDigest));
  return {format:BUNDLE_FORMAT,revision,programCount:programs.length,parts:entries};
}
export async function verifyBackupManifest(manifest,parts) {
  if(!manifest||manifest.format!==BUNDLE_FORMAT||
      !Number.isSafeInteger(manifest.revision)||manifest.revision<0||
      !Number.isSafeInteger(manifest.programCount)||manifest.programCount<0||
      manifest.programCount>MAX_PROGRAMS||
      !Array.isArray(manifest.parts)||!Array.isArray(parts)||
      manifest.parts.length!==parts.length||parts.length===0||parts.length>MAX_PROGRAMS)
    throw invalid();
  const captured=[...parts],count=manifest.programCount;
  const expected=manifest.parts.map(entry=>{
    if(!entry||!Number.isSafeInteger(entry.bytes)||entry.bytes<1||entry.bytes>524288||
        typeof entry.sha256!=='string'||!/^([a-f0-9]{64})$/.test(entry.sha256))throw invalid();
    return {bytes:entry.bytes,sha256:entry.sha256};
  });
  const programs=decodeLibraryBackupParts(captured);
  if(programs.length!==count)throw new Error('Backup manifest program count mismatch');
  const actual=await Promise.all(captured.map(backupPartDigest));
  if(actual.some((entry,i)=>entry.bytes!==expected[i].bytes||entry.sha256!==expected[i].sha256))
    throw new Error('Backup manifest part mismatch');
  return programs;
}
// The outer JSON envelope may escape already serialized backup parts.
// Bound the file before parsing or encoding. Manifest verification checks
// internal consistency, not authenticity or the identity of its creator.
export const MAX_RECOVERY_BUNDLE_BYTES=9*1024*1024;
export function decodeRecoveryBundle(text) {
  if(typeof text!=='string'||text.length>MAX_RECOVERY_BUNDLE_BYTES||
      encoder.encode(text).length>MAX_RECOVERY_BUNDLE_BYTES)throw invalid();
  const bundle=JSON.parse(text);
  if(!bundle||Array.isArray(bundle)||Object.keys(bundle).sort().join(',')!=='manifest,parts')throw invalid();
  return bundle;
}
export async function previewRecoveryBundle(text,session) {
  const {manifest,parts}=decodeRecoveryBundle(text);
  const programs=await verifyBackupManifest(manifest,parts);
  const observed=await session.refresh();
  const names=new Set(observed.programs.map(p=>p.name));
  const collisions=programs.filter(p=>names.has(p.name)).map(p=>p.name);
  return {revision:observed.revision,programCount:programs.length,collisions};
}
// Hash the precise UTF-16 code units (not UTF-8 replacement characters).
// A missing legacy key is distinct from an explicitly empty library.
async function legacyFingerprint(raw) {
  const bytes = new Uint8Array(1 + (raw === null ? 0 : raw.length * 2));
  bytes[0] = raw === null ? 0 : 1;
  if (raw !== null) for (let i=0;i<raw.length;i++) {
    const unit = raw.charCodeAt(i);
    bytes[1+i*2] = unit & 255;
    bytes[2+i*2] = unit >>> 8;
  }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b => b.toString(16).padStart(2,'0')).join('');
}
// Optional synchronous observation of the live legacy key. This is a
// fail-closed observation fence, not a transaction spanning two storage APIs.
// Once a mismatch (or an unreadable key) is observed, this handle must reopen.
export function createLegacyObservationFence(expected,readLegacy) {
  if (readLegacy!==undefined && typeof readLegacy!=='function') throw invalid();
  let fenced=false;
  return function verify() {
    if (fenced) return false;
    if (readLegacy===undefined) return true;
    try { if (readLegacy()!==expected) fenced=true; }
    catch { fenced=true; }
    return !fenced;
  };
}
// Recovery inspection does not read legacy storage and never creates a
// database, upgrades its schema, or writes a record. Export comes from the
// same completed read-only transaction even when the legacy key is invalid.
class MissingLibraryError extends Error {
  constructor() { super('Existing program library not found'); }
}
function readExistingRecord(indexedDB,name,key,decode) {
  return new Promise((resolve,reject)=>{
    let abandoned=false,missing=false;
    const request=indexedDB.open(name,1);
    request.onblocked=()=>{
      abandoned=true;
      reject(new Error('Program library recovery open blocked'));
    };
    request.onupgradeneeded=()=>{
      missing=true;
      request.transaction.abort();
    };
    request.onerror=()=>reject(missing?new MissingLibraryError():request.error);
    request.onsuccess=()=>{
      const db=request.result;
      if(abandoned){db.close();return;}
      db.onversionchange=()=>db.close();
      try{
        const tx=db.transaction(STORE,'readonly');
        let result,failure;
        tx.oncomplete=()=>{db.close();resolve(result);};
        tx.onabort=()=>{db.close();reject(failure??tx.error??new Error('Program library recovery read aborted'));};
        const read=tx.objectStore(STORE).get(key);
        read.onsuccess=()=>{
          try{
            result=decode(read.result);
          }catch(error){failure=error;tx.abort();}
        };
      }catch(error){db.close();reject(error);}
    };
  });
}
// Draft recovery remains readable even if legacy storage diverges or the
// saved-program record is malformed. A missing database is never created.
export function readDraftsForRecovery({indexedDB=globalThis.indexedDB,
    name='atto.playground.program-library.v1'}={}) {
  return readExistingRecord(indexedDB,name,DRAFT_KEY,readDraftSnapshot);
}
export async function readProgramLibraryForRecovery({indexedDB=globalThis.indexedDB,
    name='atto.playground.program-library.v1'}={}) {
  const inspected=await readExistingRecord(indexedDB,name,KEY,record=>{
    if(record===undefined)throw new Error('Existing program library not found');
    const state=snapshot(record);
    return {...state,expectedLegacy:record.legacy,legacyEpoch:migrationEpoch(record),
      parts:encodeLibraryBackupParts(record).parts};
  });
  const manifest=await createBackupManifest(inspected.revision,inspected.parts);
  return {...inspected,manifest};
}
// Read-only activation preflight. Missing, incomplete and divergent stores
// are distinct: an unavailable or incomplete database is never permission
// to silently fall back to a writable legacy library. No source is returned.
// This is an advisory snapshot, not authorization for a later mutation.
export async function inspectProgramLibraryActivation({indexedDB=globalThis.indexedDB,
    name='atto.playground.program-library.v1',legacyRaw=null,readLegacy}={}) {
  const verifyLegacy=createLegacyObservationFence(legacyRaw,readLegacy);
  const ensureLegacy=()=>{if(!verifyLegacy())throw new Error('Live legacy snapshot changed or unreadable; inspect again');};
  ensureLegacy();
  let legacyPrograms=null, fingerprint=null;
  try {
    if(legacyRaw!==null&&typeof legacyRaw!=='string')throw invalid();
    legacyPrograms=validate(legacyRaw??'[]');
  } catch { /* malformed legacy is a recovery condition, never permission to write */ }
  // Hashing failure is an unavailable capability, not malformed user data.
  if(legacyPrograms!==null)fingerprint=await legacyFingerprint(legacyRaw);
  let existing;
  try {
    existing=await readExistingRecord(indexedDB,name,KEY,record=>{
      if(record===undefined)return null;
      const state=snapshot(record);
      return {revision:state.revision,programCount:state.programs.length,
        expectedLegacy:record.legacy,legacyEpoch:migrationEpoch(record),cutoverId:record.cutoverId??null};
    });
  } catch(error) {
    if(!(error instanceof MissingLibraryError))throw error;
    ensureLegacy();
    return {kind:legacyPrograms===null?'invalid-legacy':'migration-required',
      legacyProgramCount:legacyPrograms?.length??null,legacyFingerprint:fingerprint};
  }
  ensureLegacy();
  if(existing===null)return {kind:'incomplete-library',legacyProgramCount:legacyPrograms?.length??null};
  return {...existing,legacyProgramCount:legacyPrograms?.length??null,legacyFingerprint:fingerprint,
    kind:legacyPrograms===null?'invalid-legacy':existing.expectedLegacy===fingerprint?'ready':'legacy-diverged'};
}

// Pure cutover journal planner. No storage writes, automatic recovery, or
// fallback are performed here. All transitions require a shared Web Lock in
// the eventual executor. A journal ID binds the new DB to this migration,
// not merely to a coincidentally identical legacy snapshot.
const validFingerprint=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const validCutoverId=validDraftId;
export function decodeStorageAuthority(raw) {
  if(raw===null)return null;
  if(typeof raw!=='string'||raw.length>512)throw invalid();
  const value=JSON.parse(raw);
  if(!value||Array.isArray(value)||value.version!==1||
      !['pending','active'].includes(value.phase)||!validCutoverId(value.id)||
      !validFingerprint(value.legacyFingerprint)||
      Object.keys(value).sort().join(',')!=='id,legacyFingerprint,phase,version')throw invalid();
  return {version:1,phase:value.phase,id:value.id,legacyFingerprint:value.legacyFingerprint};
}
export function planStorageCutover(authorityRaw,inspection) {
  let journal;
  try { journal=decodeStorageAuthority(authorityRaw); }
  catch { return {kind:'blocked',reason:'invalid-authority'}; }
  const block=reason=>({kind:'blocked',reason});
  if(!inspection||!['ready','migration-required'].includes(inspection.kind)||
      !validFingerprint(inspection.legacyFingerprint))return block('recovery-required');
  if(inspection.kind==='ready'&&(!Number.isSafeInteger(inspection.revision)||inspection.revision<0||
      !Number.isSafeInteger(inspection.legacyEpoch)||inspection.legacyEpoch<0||
      inspection.legacyEpoch>inspection.revision))return block('invalid-inspection');
  if(journal===null)return inspection.kind==='migration-required'
    ? {kind:'begin',legacyFingerprint:inspection.legacyFingerprint}
    : block('unowned-database');
  if(journal.legacyFingerprint!==inspection.legacyFingerprint)return block('legacy-diverged');
  if(inspection.kind==='migration-required')return journal.phase==='pending'
    ? {kind:'resume-create',journal} : block('active-database-missing');
  if(inspection.cutoverId!==journal.id)return block('database-identity-mismatch');
  if(journal.phase==='pending')return inspection.revision===0&&inspection.legacyEpoch===0
    ? {kind:'finalize',journal:{...journal,phase:'active'}} : block('pending-database-mutated');
  return inspection.legacyEpoch===0?{kind:'open-active',journal}:block('migration-epoch-changed');
}

// Advisory, read-only consent snapshot. Never exposes saved source or
// initializes storage. Use a dedicated storage/database pair in tests.
export async function inspectStorageCutover({storage=globalThis.localStorage,
    indexedDB=globalThis.indexedDB,name='atto.playground.program-library.v1'}={}) {
  const authorityRaw=storage.getItem(STORAGE_AUTHORITY_KEY);
  const readLegacy=()=>storage.getItem(STORAGE_KEY);
  const legacyRaw=readLegacy();
  const inspection=await inspectProgramLibraryActivation({indexedDB,name,legacyRaw,readLegacy});
  if(storage.getItem(STORAGE_AUTHORITY_KEY)!==authorityRaw||readLegacy()!==legacyRaw)
    throw new Error('Storage changed; inspect and confirm again');
  return {authorityRaw,inspection,plan:planStorageCutover(authorityRaw,inspection)};
}
const consentFields=state=>[state?.kind,state?.legacyFingerprint,state?.cutoverId??null,
  state?.revision??null,state?.legacyEpoch??null,state?.legacyProgramCount??null,state?.programCount??null];
// Experimental executor. Caller must obtain explicit consent after inspection.
// Never delete legacy data or reset an ambiguous journal. Never return a
// writable library from this function. The public picker is not wired to it.
export async function executeStorageCutover({storage=globalThis.localStorage,
    indexedDB=globalThis.indexedDB,name='atto.playground.program-library.v1',
    locks=globalThis.navigator?.locks,consent,makeId=()=>crypto.randomUUID()}={}) {
  if(!consent||!consent.inspection||
      (consent.authorityRaw!==null&&typeof consent.authorityRaw!=='string'))throw invalid();
  const expectedRaw=consent.authorityRaw,expectedFields=consentFields(consent.inspection);
  return withProgramStorageLock(async()=>{
    const state=await inspectStorageCutover({storage,indexedDB,name});
    const stale=()=>new Error('Storage changed; inspect and confirm again');
    if(state.authorityRaw!==expectedRaw||
        JSON.stringify(consentFields(state.inspection))!==JSON.stringify(expectedFields))throw stale();
    if(!['begin','resume-create','finalize'].includes(state.plan.kind))
      throw new Error('Storage cutover blocked: '+(state.plan.reason??state.plan.kind));
    const legacyRaw=storage.getItem(STORAGE_KEY);
    let markerRaw=expectedRaw;
    const guard=()=>{
      if(storage.getItem(STORAGE_AUTHORITY_KEY)!==markerRaw||
          storage.getItem(STORAGE_KEY)!==legacyRaw)throw stale();
      return legacyRaw;
    };
    // Revalidate raw bytes after the asynchronous consent inspection.
    if(await legacyFingerprint(legacyRaw)!==state.inspection.legacyFingerprint)throw stale();
    guard();
    const publish=journal=>{
      guard();
      const next=JSON.stringify(journal);
      storage.setItem(STORAGE_AUTHORITY_KEY,next);
      markerRaw=next;
      guard();
    };
    let journal;
    if(state.plan.kind==='begin'){
      const id=makeId();
      if(!validCutoverId(id))throw invalid();
      journal={version:1,phase:'pending',id,legacyFingerprint:state.inspection.legacyFingerprint};
      publish(journal);
    }else journal=decodeStorageAuthority(markerRaw);
    if(state.plan.kind==='begin'||state.plan.kind==='resume-create'){
      const library=await openProgramLibrary({indexedDB,name,legacyRaw,readLegacy:guard,
        activation:{...state.inspection,cutoverId:journal.id}});
      library.close();
    }
    // Verify the committed record, not a write-request success. A failure
    // leaves the pending journal intact for explicit reinspection/recovery.
    const verified=await inspectProgramLibraryActivation({indexedDB,name,legacyRaw,readLegacy:guard});
    const decision=planStorageCutover(markerRaw,verified);
    if(decision.kind!=='finalize')throw new Error('Storage cutover blocked: '+(decision.reason??decision.kind));
    publish(decision.journal);
    return {kind:'active',journal:decision.journal,revision:verified.revision,programCount:verified.programCount};
  },{locks,requireLock:true});
}

export async function openProgramLibrary({indexedDB=globalThis.indexedDB,
    name='atto.playground.program-library.v1',legacyRaw=null,recovery,readLegacy,activation}={}) {
  const programs = validate(legacyRaw ?? '[]');
  const initial = JSON.stringify(programs);
  // Capture confirmation before yielding to asynchronous hashing/open.
  const confirmed = recovery===undefined ? undefined : {
    expectedLegacy:recovery?.expectedLegacy,expectedRevision:recovery?.expectedRevision,
    onConflict:recovery?.onConflict
  };
  if (confirmed && (typeof confirmed.expectedLegacy!=='string' ||
      !/^[a-f0-9]{64}$/.test(confirmed.expectedLegacy) ||
      !Number.isSafeInteger(confirmed.expectedRevision) || confirmed.expectedRevision<0 ||
      !['reject','keep','replace'].includes(confirmed.onConflict))) throw invalid();
  // Bind explicit activation consent to the exact preflight fingerprint and
  // (for an existing library) revision and migration epoch. Copy before await.
  const admission=activation===undefined?undefined:{
    kind:activation?.kind,legacyFingerprint:activation?.legacyFingerprint,
    revision:activation?.revision,legacyEpoch:activation?.legacyEpoch,cutoverId:activation?.cutoverId
  };
  if(admission&&(confirmed||typeof readLegacy!=='function'||
      !['migration-required','ready'].includes(admission.kind)||
      typeof admission.legacyFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(admission.legacyFingerprint)||
      (admission.cutoverId!==undefined&&admission.cutoverId!==null&&!validCutoverId(admission.cutoverId))||
      (admission.kind==='ready'&&(!Number.isSafeInteger(admission.revision)||admission.revision<0||
        !Number.isSafeInteger(admission.legacyEpoch)||admission.legacyEpoch<0||admission.legacyEpoch>admission.revision))))
    throw invalid();
  const staleActivation=()=>new Error('Activation snapshot changed; inspect and confirm again');
  const verifyLegacy=createLegacyObservationFence(legacyRaw,readLegacy);
  const staleLegacy=()=>new Error('Live legacy snapshot changed or unreadable; reopen before writing');
  if (!verifyLegacy()) throw staleLegacy();
  const legacy = await legacyFingerprint(legacyRaw);
  if(admission&&admission.legacyFingerprint!==legacy)throw staleActivation();
  return new Promise((resolve,reject) => {
    let abandoned = false, createdSchema = false, upgradeFailure;
    const request = indexedDB.open(name,1);
    request.onblocked = () => { abandoned=true; reject(new Error('Program library upgrade blocked')); };
    request.onerror = () => reject(upgradeFailure??(admission?.kind==='ready'&&abandoned?staleActivation():request.error));
    request.onupgradeneeded = () => {
      if (abandoned || admission?.kind==='ready') {
        abandoned=true;request.transaction.abort();return;
      }
      try {
        const store=request.result.createObjectStore(STORE);
        createdSchema=true;
        // For journal-bound creation, schema and initial record commit in
        // the SAME versionchange transaction. An abort leaves no empty DB.
        if(admission?.kind==='migration-required'&&admission.cutoverId){
          if(!verifyLegacy())throw staleLegacy();
          store.add({revision:0,raw:initial,legacy,legacyEpoch:0,cutoverId:admission.cutoverId},KEY);
        }
      }catch(error){upgradeFailure=error;request.transaction.abort();}
    };
    request.onsuccess = async () => {
      const db = request.result;
      if (abandoned) { db.close(); return; }
      db.onversionchange = () => db.close();
      function transaction(mode,operation,key=KEY) {
        return new Promise((resolve,reject) => {
          const tx = db.transaction(STORE,mode);
          let result, failure;
          tx.oncomplete = () => resolve(result);
          tx.onabort = () => reject(failure ?? tx.error ?? new Error('Program library transaction aborted'));
          const store = tx.objectStore(STORE);
          const read = store.get(key);
          read.onsuccess = () => {
            try { result = operation(read.result,store); }
            catch (error) { failure=error; tx.abort(); }
          };
        });
      }
      let openedEpoch;
      try {
        openedEpoch = await transaction('readwrite',(record,store) => {
          if (!verifyLegacy()) throw staleLegacy();
          if(admission){
            if(admission.kind==='migration-required'){
              if(!createdSchema)throw staleActivation();
              if(admission.cutoverId){
                if(!record||record.revision!==0||record.raw!==initial||
                    record.legacy!==legacy||migrationEpoch(record)!==0||
                    record.cutoverId!==admission.cutoverId)throw staleActivation();
              }else if(record!==undefined)throw staleActivation();
            }else{
              if(record===undefined||record.revision!==admission.revision||
                  migrationEpoch(record)!==admission.legacyEpoch||record.legacy!==legacy||
                  (record.cutoverId??null)!==(admission.cutoverId??null))throw staleActivation();
            }
          }
          if (record !== undefined) {
            snapshot(record);
            if (confirmed) {
              const next=planLegacyRecovery(record,programs,legacy,confirmed);
              store.put(next,KEY);
              return migrationEpoch(next);
            }
            if (record.legacy !== legacy) throw legacyDivergence(record);
            return migrationEpoch(record);
          }
          if (confirmed) throw new Error('Legacy recovery requires an existing library');
          const created = {revision:0,raw:initial,legacy,legacyEpoch:0,
            ...(admission?.cutoverId?{cutoverId:admission.cutoverId}:{})};
          store.add(created,KEY);
          return 0;
        });
      } catch (error) { db.close(); reject(error); return; }
      const assertBoundRecord=record=>{
        if(admission?.cutoverId&&(record?.cutoverId!==admission.cutoverId||
            record.legacy!==legacy||migrationEpoch(record)!==openedEpoch))
          throw new Error('Storage database identity changed; reopen required');
      };
      resolve({
        close:() => db.close(),
        read:() => transaction('readonly',record => {assertBoundRecord(record);return snapshot(record);}),
        readDrafts:() => transaction('readonly',readDraftSnapshot,DRAFT_KEY),
        async checkpointDraft(draft,expectedRevision) {
          const captured=captureDraft(draft);
          return transaction('readwrite',(record,store)=>{
            const next=planDraftMutation(record,{kind:'checkpoint',draft:captured},expectedRevision);
            store.put(next,DRAFT_KEY);
            return next;
          },DRAFT_KEY);
        },
        async discardDraft(id,expectedRevision) {
          if (!validDraftId(id)) throw invalid();
          return transaction('readwrite',(record,store)=>{
            const next=planDraftMutation(record,{kind:'discard',id},expectedRevision);
            store.put(next,DRAFT_KEY);
            return next;
          },DRAFT_KEY);
        },
        exportBackupParts:() => transaction('readonly',record=>encodeLibraryBackupParts(record)),
        async exportBackupBundle() {
          const {revision,parts}=await transaction('readonly',record=>encodeLibraryBackupParts(record));
          return {manifest:await createBackupManifest(revision,parts),parts};
        },
        async exportBackup(selection) {
          if (selection!==undefined && !Array.isArray(selection)) throw invalid();
          const captured = selection===undefined ? undefined : [...selection];
          return transaction('readonly',record=>{assertBoundRecord(record);return encodeLibraryBackup(record,captured);});
        },
        // Create-if-absent may proceed despite unrelated revisions. Destructive
        // edits require the exact library revision. Capture input before queuing.
        async mutate(operation,expectedRevision) {
          let captured;
          if(operation?.kind==='importBundle'){
            const onConflict=operation.onConflict??'reject';
            if(!['reject','keep','replace'].includes(onConflict))throw invalid();
            const programs=await verifyBackupManifest(operation.manifest,operation.parts);
            captured={kind:'import',programs,onConflict};
          } else captured=captureOperation(operation);
          return transaction('readwrite',(record,store) => {
            snapshot(record);
            assertBoundRecord(record);
            if (record.legacy!==legacy || migrationEpoch(record)!==openedEpoch) throw legacyDivergence(record);
            if (!verifyLegacy()) throw staleLegacy();
            const committed = planMutation(record,captured,expectedRevision);
            store.put(committed,KEY);
            return snapshot(committed);
          });
        }
      });
    };
  });
}

// Editor boundary: notifications contain no source and are only invalidation
// hints. The database is authoritative; observing a newer revision never
// changes the revision attached to an already loaded draft.
export function createEditorLibrarySession({library,channel,onChange=()=>{},onError=()=>{}}) {
  let closed=false,latest=null;
  const listeners=new Set();
  const assertOpen=()=>{if(closed)throw new Error('Program library session closed');};
  const report=error=>{try{onError(error);}catch{/* UI callback is advisory */}};
  const adopt=state=>{
    if(closed)return;
    if(latest===null||state.revision>latest.revision){
      latest=structuredClone(state);
      try{onChange(structuredClone(latest));}catch(error){report(error);}
      for(const listener of [...listeners]){
        try{listener(structuredClone(latest));}catch(error){report(error);}
      }
    }
  };
  async function refresh(){
    assertOpen();
    const state=await library.read();
    assertOpen();
    adopt(state);
    return structuredClone(latest);
  }
  // Coalesce advisory peer notifications. At most one notification-driven
  // read is in flight and one trailing refresh is requested. Explicit user
  // reads are independent, and the committed revision remains authoritative.
  let notificationRead=false,notificationPending=false;
  async function drainNotifications(){
    notificationRead=true;
    try {
      while(!closed&&notificationPending){
        notificationPending=false;
        try{await refresh();}catch(error){if(!closed)report(error);}
      }
    } finally {notificationRead=false;}
  }
  const receive=()=>{
    if(closed)return;
    notificationPending=true;
    if(!notificationRead)void drainNotifications();
  };
  channel?.addEventListener('message',receive);
  return {
    refresh,
    subscribe(listener){
      assertOpen();
      if(typeof listener!=='function')throw invalid();
      listeners.add(listener);
      return ()=>listeners.delete(listener);
    },
    async exportBackup(){
      assertOpen();
      return library.exportBackup();
    },
    async load(name){
      const state=await refresh();
      const program=state.programs.find(p=>p.name===name);
      if(!program)throw new Error('Saved program not found');
      return {program,revision:state.revision};
    },
    async commit(operation,observedRevision){
      assertOpen();
      // Never replace an editor's observed revision with the latest list
      // revision. Concurrent edits must surface a conflict, not overwrite.
      const state=await library.mutate(operation,observedRevision);
      if(!closed){
        adopt(state);
        try{channel?.postMessage({kind:'program-library-changed'});}catch(error){report(error);}
      }
      return structuredClone(state);
    },
    close(){
      if(closed)return;
      closed=true;
      notificationPending=false;
      listeners.clear();
      channel?.removeEventListener('message',receive);
      try{channel?.close();}finally{library.close();}
    }
  };
}

// Public-editor boundary, not yet wired to the public picker. A session
// exists only for a matching active journal, and never initializes storage.
// Once any authority or legacy mismatch is observed the handle is fenced
// for its remaining lifetime, even if the old marker is later restored.
export async function openActiveProgramSession({storage=globalThis.localStorage,
    indexedDB=globalThis.indexedDB,name='atto.playground.program-library.v1',
    locks=globalThis.navigator?.locks,channel,onChange,onError}={}) {
  return withProgramStorageLock(async()=>{
    const state=await inspectStorageCutover({storage,indexedDB,name});
    if(state.plan.kind!=='open-active')
      throw new Error('Transactional session blocked: '+(state.plan.reason??state.plan.kind));
    const marker=state.authorityRaw,legacyRaw=storage.getItem(STORAGE_KEY);
    let fenced=false,closed=false;
    const guard=()=>{
      if(closed)throw new Error('Program library session closed');
      if(!fenced){
        try{fenced=storage.getItem(STORAGE_AUTHORITY_KEY)!==marker||
          storage.getItem(STORAGE_KEY)!==legacyRaw;}
        catch{fenced=true;}
      }
      if(fenced)throw new Error('Storage authority changed or unreadable; reopen required');
      return legacyRaw;
    };
    if(await legacyFingerprint(legacyRaw)!==state.inspection.legacyFingerprint)
      throw new Error('Storage changed; inspect again');
    guard();
    const library=await openProgramLibrary({indexedDB,name,legacyRaw,readLegacy:guard,activation:state.inspection});
    try{
      guard();
      const read=async action=>{
        guard();
        const result=await action();
        guard();
        return result;
      };
      return createEditorLibrarySession({channel,onChange,onError,library:{
        read:()=>read(()=>library.read()),
        exportBackup:()=>read(()=>library.exportBackup()),
        mutate:async(operation,revision)=>{
          guard();
          // The picker uses single-program operations and portable JSON
          // imports. Copy primitive fields before waiting for the lock.
          const {kind,name,source,updatedAt,newName,backup,onConflict,bundleText}=operation??{};
          if(kind==='restoreBundle'){
            if(!['reject','keep','replace'].includes(onConflict)||
                !Number.isSafeInteger(revision)||revision<0)throw invalid();
            const {manifest,parts}=decodeRecoveryBundle(bundleText);
            await verifyBackupManifest(manifest,parts);
            return withProgramStorageLock(()=>{
              guard();
              return library.mutate({kind:'importBundle',manifest,parts,onConflict},revision);
            },{locks,requireLock:true});
          }
          if(!['create','replace','delete','rename','import'].includes(kind))throw invalid();
          const captured={kind,name,source,updatedAt,newName,backup,onConflict};
          captureOperation(captured);
          return withProgramStorageLock(()=>{
            guard();
            // The underlying IndexedDB transaction rechecks the guard and
            // record identity immediately before the actual mutation.
            return library.mutate(captured,revision);
          },{locks,requireLock:true});
        },
        close(){closed=true;library.close();}
      }});
    }catch(error){library.close();throw error;}
  },{locks,requireLock:true});
}
