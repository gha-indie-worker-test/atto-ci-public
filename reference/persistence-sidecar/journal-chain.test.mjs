import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {JournalChain,genesis,link} from './journal-chain.mjs';
const scope=['t','a','main'];
const event=(version,payload,opId='cmd')=>({version,schemaVersion:1,opId,payload:Buffer.from(payload)});
function fixture(fn){const db=new DatabaseSync(':memory:');try{fn(db,new JournalChain(db))}finally{db.close()}}
test('incremental head agrees with ordered replay across batches',()=>fixture((db,c)=>{
  const a=event(1,'one'),b=event(2,'two'),d=event(3,'three','next');
  db.exec('BEGIN');c.append(scope,0,[a,b]);db.exec('COMMIT');
  db.exec('BEGIN');c.append(scope,2,[d]);db.exec('COMMIT');
  const expected=[a,b,d].reduce(link,genesis(scope));assert.deepEqual(c.verify(scope,{version:3,head:expected}),{version:3,head:expected});
  assert.notEqual(expected,[event(1,'two'),event(2,'one'),d].reduce(link,genesis(scope)));
}));
test('SQLite abort rolls back chain and event rows together',()=>fixture((db,c)=>{
  db.exec('CREATE TABLE events(v INTEGER PRIMARY KEY)');db.exec('BEGIN');db.exec('INSERT INTO events VALUES(1)');c.append(scope,0,[event(1,'one')]);db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT count(*) n FROM events').get().n,0);assert.equal(c.head(scope,0).head,genesis(scope));
}));
test('old nonempty streams cannot silently mint chain heads',()=>fixture((db,c)=>{
  assert.throws(()=>c.append(scope,1,[event(2,'two')]),/CHAIN_MIGRATION_REQUIRED/);
  c.append(scope,0,[event(1,'one')]);c.invalidate(scope);assert.throws(()=>c.head(scope,1),/CHAIN_MIGRATION_REQUIRED/);
}));
test('tampered head, wrong scope, and gap fail closed',()=>fixture((db,c)=>{
  const actual=c.append(scope,0,[event(1,'one')]);assert.throws(()=>c.append(scope,1,[event(3,'gap')]),/CHAIN_GAP/);
  assert.throws(()=>c.verify(['t','b','main'],actual),/CHAIN_MIGRATION_REQUIRED/);
  db.prepare('UPDATE event_chain_v1 SET digest=?').run('0'.repeat(64));assert.throws(()=>c.verify(scope,actual),/CHAIN_REPLAY_MISMATCH/);
  db.exec('UPDATE event_chain_v1 SET version=2');assert.throws(()=>c.head(scope,1),/CORRUPT_CHAIN_HEAD/);
}));
