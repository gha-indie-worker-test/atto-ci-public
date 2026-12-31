import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RollbackAnchorStore } from './rollback-anchor.mjs';
import { genesis,link,JournalChain } from './journal-chain.mjs';
const scope=['tenant','actor','main'], other=['tenant','other','main'];
const init=(s=scope)=>({version:0,head:genesis(s)});
const ev=(version,body)=>({version,schemaVersion:1,opId:'op'+version,payload:Buffer.from(body)});
const events=[ev(1,'+3'),ev(2,'+5'),ev(3,'-2')];
const proof=(es,s=scope)=>({version:es.length,head:es.reduce(link,genesis(s))});
function fixture(fn){
 const dir=mkdtempSync(join(tmpdir(),'atto-anchor-')),path=join(dir,'anchor.db'),stores=[];
 const open=(create=false)=>{const a=new RollbackAnchorStore(path,{create});stores.push(a);return a;};
 try{fn(open,path,dir)}finally{for(const a of stores)try{a.close()}catch{}rmSync(dir,{recursive:true,force:true})}
}
test('explicit provisioning; no implicit genesis on missing scope or file',()=>fixture((open,path)=>{
 assert.throws(()=>open());const a=open(true);assert.throws(()=>a.read(scope),/ANCHOR_NOT_PROVISIONED/);
 assert.throws(()=>a.provisionEmpty(scope,proof(events)),/ANCHOR_REQUIRES_EMPTY_STREAM/);
 assert.deepEqual(a.provisionEmpty(scope,init()),init());assert.throws(()=>a.provisionEmpty(scope,init()),/ANCHOR_ALREADY_PROVISIONED/);
 assert.throws(()=>a.read(other),/ANCHOR_NOT_PROVISIONED/);assert.throws(()=>open(true),/EEXIST/);
}));
test('append from genesis and exact prefix survives restart',()=>fixture((open)=>{
 let a=open(true);a.provisionEmpty(scope,init());const p=proof(events.slice(0,2));assert.deepEqual(a.advance(scope,init(),events.slice(0,2),p),p);a.close();
 a=open();assert.deepEqual(a.read(scope),p);assert.deepEqual(a.verifyHistory(scope,events,proof(events)),{anchor:p,committed:proof(events),unanchoredEvents:1});
 assert.deepEqual(a.advance(scope,p,events.slice(2),proof(events)),proof(events));
}));
test('stale competing writers, fork, gap, wrong committed head do not advance',()=>fixture(open=>{
 const a=open(true),b=open();a.provisionEmpty(scope,init());const p=proof(events.slice(0,1));a.advance(scope,init(),events.slice(0,1),p);
 assert.throws(()=>b.advance(scope,init(),[ev(1,'fork')],proof([ev(1,'fork')])),/ANCHOR_CAS_CONFLICT/);
 assert.throws(()=>b.advance(scope,p,[ev(3,'gap')],proof(events)),/ANCHOR_GAP/);
 assert.throws(()=>b.advance(scope,p,[ev(2,'fork')],proof(events.slice(0,2))),/ANCHOR_COMMIT_PROOF_MISMATCH/);
 assert.deepEqual(b.read(scope),p);
}));
test('rolled-back or substituted journal prefix rejected even with matching final sum',()=>fixture(open=>{
 const a=open(true);a.provisionEmpty(scope,init());a.advance(scope,init(),events.slice(0,2),proof(events.slice(0,2)));
 assert.throws(()=>a.verifyHistory(scope,events.slice(0,1),proof(events.slice(0,1))),/ANCHOR_ROLLBACK/);
 const reordered=[ev(1,'+5'),ev(2,'+3'),ev(3,'-2')];assert.throws(()=>a.verifyHistory(scope,reordered,proof(reordered)),/ANCHOR_PREFIX_MISMATCH/);
 assert.throws(()=>a.verifyHistory(scope,events,proof(events,other)),/ANCHOR_COMMIT_PROOF_MISMATCH/);
}));
test('journal commits ahead of anchor, recovery detects the gap and catches up',()=>fixture((open,path,dir)=>{
 const a=open(true);a.provisionEmpty(scope,init());const db=new DatabaseSync(join(dir,'journal.db'));const c=new JournalChain(db);
 try{db.exec('BEGIN');const p=c.append(scope,0,events);db.exec('COMMIT');assert.equal(a.verifyHistory(scope,events,p).unanchoredEvents,3);a.advance(scope,init(),events,p);assert.equal(a.verifyHistory(scope,events,p).unanchoredEvents,0);}finally{db.close()}
}));
test('anchor abort preserves previous revision and SQL delete/downgrade guards',()=>fixture((open,path)=>{
 const a=open(true);a.provisionEmpty(scope,init());const db=new DatabaseSync(path);
 try{db.exec("CREATE TRIGGER injected BEFORE UPDATE ON rollback_anchor_v1 BEGIN SELECT RAISE(ABORT,'injected'); END");assert.throws(()=>a.advance(scope,init(),events,proof(events)),/injected/);assert.deepEqual(a.read(scope),init());db.exec('DROP TRIGGER injected');a.advance(scope,init(),events,proof(events));assert.throws(()=>db.exec('UPDATE rollback_anchor_v1 SET version=0'),/ANCHOR_NON_MONOTONIC/);assert.throws(()=>db.exec('DELETE FROM rollback_anchor_v1'),/ANCHOR_DELETE_DENIED/);}finally{db.close()}
}));
test('SIGKILL before and after anchor commit; WAL restart retains only committed version',()=>fixture((open,path)=>{
 const a=open(true);a.provisionEmpty(scope,init());const p=proof(events.slice(0,1));
 // Before commit: direct provider SQL fault injection. After commit: actual advance API.
 const childBefore=`import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync(${JSON.stringify(path)});db.exec('BEGIN IMMEDIATE');db.prepare('UPDATE rollback_anchor_v1 SET version=1,digest=?').run(${JSON.stringify(p.head)});process.kill(process.pid,'SIGKILL');`;
 const childAfter=`import {RollbackAnchorStore} from ${JSON.stringify(new URL('./rollback-anchor.mjs',import.meta.url).href)};const a=new RollbackAnchorStore(${JSON.stringify(path)});a.advance(${JSON.stringify(scope)},${JSON.stringify(init())},[{version:1,schemaVersion:1,opId:'op1',payload:Buffer.from('+3')}],${JSON.stringify(p)});process.kill(process.pid,'SIGKILL');`;
 for(const [code,expected] of [[childBefore,init()],[childAfter,p]]){const r=spawnSync(process.execPath,['--disable-warning=ExperimentalWarning','--input-type=module','-e',code],{timeout:10000});assert.equal(r.signal,'SIGKILL',r.stderr?.toString());assert.deepEqual(open().read(scope),expected);}
}));
test('bounds, malformed scope, and missing anchor table fail closed',()=>fixture((open,path)=>{
 const a=open(true);a.provisionEmpty(scope,init());assert.throws(()=>a.advance(scope,init(),[],init()),/ANCHOR_BATCH_LIMIT/);assert.throws(()=>a.advance(scope,init(),Array(257).fill(events[0]),proof(events)),/ANCHOR_BATCH_LIMIT/);assert.throws(()=>a.read(['tenant','bad\n','main']),/INVALID_ANCHOR_SCOPE/);assert.throws(()=>a.advance(scope,init(),[{...events[0],payload:Buffer.alloc(1048577)}],proof(events)),/INVALID_CHAIN_EVENT/);
 a.close();const db=new DatabaseSync(path);db.exec('DROP TABLE rollback_anchor_v1');db.close();assert.throws(()=>open(),/no such table/);
}));
