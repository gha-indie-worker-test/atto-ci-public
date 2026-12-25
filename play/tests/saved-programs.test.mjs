import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, STORAGE_AUTHORITY_KEY, STORAGE_WRITE_LOCK, withProgramStorageLock, MAX_PROGRAMS, MAX_SOURCE_BYTES, readPrograms, saveProgram, deleteProgram, parsePrograms, exportPrograms, decodeBackup, importPrograms, BACKUP_FORMAT, MAX_BACKUP_BYTES, MAX_STORAGE_CODE_UNITS } from '../src/saved-programs.js';
function memory() { const m = new Map(); return {getItem:k=>m.get(k)??null, setItem:(k,v)=>m.set(k,v)}; }
test('save/overwrite/restore/delete custom programs by name', () => {
  const m = memory();
  saveProgram(m, 'First', 'return 42;', 100);
  assert.equal(readPrograms(m)[0].source, 'return 42;');
  saveProgram(m, 'First', 'return 7;', 101);
  assert.equal(readPrograms(m).length, 1);
  saveProgram(m, 'Second', 'return 8;', 102);
  assert.deepEqual(readPrograms(m).map(p=>p.name), ['Second', 'First']);
  deleteProgram(m, 'First');
  assert.deepEqual(readPrograms(m).map(p=>p.name), ['Second']);
  assert.ok(m.getItem(STORAGE_KEY));
});
test('malformed local data is rejected without treating user strings as markup', () => {
  assert.deepEqual(parsePrograms('invalid'), []);
  assert.deepEqual(parsePrograms('{}'), []);
  const data = [{name:'<img onerror=evil>',source:'<script>text</script>'},
    {name:'hello',source:'code'},{name:'hello',source:'duplicated'},
    {name:'',source:'bad'},{name:'bad',source:'x'.repeat(MAX_SOURCE_BYTES+1)}];
  const good = parsePrograms(JSON.stringify(data));
  assert.deepEqual(good.map(p=>p.name), ['<img onerror=evil>', 'hello']);
  assert.equal(good[0].source, '<script>text</script>');
});
test('capacity, validation and storage errors fail without overwriting prior records', () => {
  const m = memory();
  for (const name of ['', ' ', 'x'.repeat(65), 'a\nb'])
    assert.throws(()=>saveProgram(m,name,'source'),/name/i);
  assert.throws(()=>saveProgram(m,'good','🚀'.repeat(20000)),/64 KiB/);
  assert.equal(m.getItem(STORAGE_KEY),null);
  for(let i=0;i<MAX_PROGRAMS;i++)saveProgram(m,'entry'+i,'return 1;');
  assert.throws(()=>saveProgram(m,'overflow','return 1;'),/maximum/);
  saveProgram(m,'entry0','updated');
  assert.equal(readPrograms(m)[0].source,'updated');
  assert.throws(()=>saveProgram({getItem:()=>null,setItem:()=>{throw Error('QuotaExceededError')}},'ok','x'),/QuotaExceededError/);
});

test('portable JSON backup roundtrip and atomic merge across devices', () => {
  const a = memory(), b = memory();
  saveProgram(a,'🚀 Demo','fnc main() -> int { return 42; }',1);
  saveProgram(a,'Second','<img onerror="evil">',2);
  const json = exportPrograms(a);
  assert.equal(JSON.parse(json).format, BACKUP_FORMAT);
  assert.deepEqual(decodeBackup(json).map(p=>p.name), ['Second','🚀 Demo']);
  const result = importPrograms(b,json);
  assert.equal(result.imported,2);
  assert.deepEqual(readPrograms(b),readPrograms(a));
  assert.equal(importPrograms(b,json,{onConflict:'keep'}).imported,0);
  assert.throws(()=>importPrograms(b,json),/Import conflict/);
  saveProgram(a,'Second','updated',3);
  assert.equal(importPrograms(b,exportPrograms(a),{onConflict:'replace'}).imported,2);
  assert.equal(readPrograms(b)[0].source,'updated');
});
test('backup corruption and collisions fail closed without changing existing data', () => {
  const m=memory();
  saveProgram(m,'safe','42',7);
  const before=m.getItem(STORAGE_KEY);
  const backup=JSON.parse(exportPrograms(m));
  for (const invalid of [
    '{!', '{}', JSON.stringify({...backup,format:'unknown'}),
    JSON.stringify({...backup, programs:[backup.programs[0],backup.programs[0]]}),
    JSON.stringify({...backup, programs:[{name:'x',source:'abc',updatedAt:-1}]}),
    JSON.stringify({...backup, programs:[{name:'a\nb',source:'a',updatedAt:1}]}),
    ' '.repeat(MAX_BACKUP_BYTES+1)
  ]) {
    assert.throws(()=>importPrograms(m,invalid));
    assert.equal(m.getItem(STORAGE_KEY),before);
  }
  assert.throws(()=>importPrograms(m, exportPrograms(m), {onConflict:'unknown'}));
  assert.equal(m.getItem(STORAGE_KEY),before);
});
test('quota errors and corrupted localStorage never erase current records', () => {
  const m=memory();
  saveProgram(m,'a','hello',10);
  const json=exportPrograms(m);
  m.setItem(STORAGE_KEY,'{oops');
  assert.throws(()=>saveProgram(m,'b','new'),/malformed/);
  assert.throws(()=>deleteProgram(m,'a'),/malformed/);
  assert.throws(()=>exportPrograms(m),/malformed/);
  assert.throws(()=>importPrograms(m,json),/malformed/);
  assert.equal(m.getItem(STORAGE_KEY),'{oops');
  const quota={getItem:()=>null,setItem:()=>{throw Error('QuotaExceededError')}};
  assert.throws(()=>importPrograms(quota,json),/QuotaExceededError/);
});

test('aggregate storage admission preserves a readable library on rejected save and import', () => {
  const m = memory(), code = 'x'.repeat(MAX_SOURCE_BYTES);
  for (let i = 0; i < 15; i++) saveProgram(m, 'entry'+i, code, i);
  const before = m.getItem(STORAGE_KEY);
  assert.ok(before.length < MAX_STORAGE_CODE_UNITS);
  assert.equal(readPrograms(m).length, 15);
  assert.throws(() => saveProgram(m, 'overflow', code, 16), /storage limit/);
  assert.equal(m.getItem(STORAGE_KEY), before);
  const incoming = memory();
  saveProgram(incoming, 'imported', code, 17);
  assert.throws(() => importPrograms(m, exportPrograms(incoming)), /storage limit/);
  assert.equal(m.getItem(STORAGE_KEY), before);
  deleteProgram(m, 'entry0');
  assert.equal(readPrograms(m).length, 14);
  assert.equal(importPrograms(m, exportPrograms(incoming)).imported, 1);
  assert.equal(readPrograms(m).length, 15);
});

test('serialized admission counts JSON escaping and preserves prior records', () => {
  const m = memory(), code = '\\'.repeat(MAX_SOURCE_BYTES);
  for (let i = 0; i < 7; i++) saveProgram(m, 'entry'+i, code, i);
  const before = m.getItem(STORAGE_KEY);
  assert.throws(() => saveProgram(m, 'overflow', code, 8), /storage limit/);
  assert.equal(m.getItem(STORAGE_KEY), before);
  assert.equal(readPrograms(m).length, 7);
});

test('noncanonical save timestamps never mutate the library', () => {
  const m = memory();
  saveProgram(m, 'safe', 'source', 1);
  const before = m.getItem(STORAGE_KEY);
  for (const timestamp of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER+1, '1', null]) {
    assert.throws(() => saveProgram(m, 'safe', 'replacement', timestamp), /timestamp/);
    assert.equal(m.getItem(STORAGE_KEY), before);
  }
});

test('bounded transition model agrees with actual storage mutations', () => {
  const names=['a','b','c'];
  const ops=names.flatMap(n=>[{kind:'save',name:n,source:'hello'},{kind:'save',name:n,source:'🚀'},{kind:'delete',name:n}]);
  let cases=0;
  function visit(history, depth) {
    if (depth===0) {
      const m=memory(); let model=[];
      for (const [i,o] of history.entries()) {
        const before=m.getItem(STORAGE_KEY);
        if(o.kind==='save') {
          model=[{name:o.name,source:o.source,updatedAt:i},...model.filter(p=>p.name!==o.name)];
          assert.deepEqual(saveProgram(m,o.name,o.source,i),model);
        } else if(model.some(p=>p.name===o.name)) {
          model=model.filter(p=>p.name!==o.name);
          assert.deepEqual(deleteProgram(m,o.name),model);
        } else {
          assert.throws(()=>deleteProgram(m,o.name),/not found/);
          assert.equal(m.getItem(STORAGE_KEY),before);
        }
        assert.deepEqual(readPrograms(m),model);
      }
      cases++; return;
    }
    for(const op of ops) visit([...history,op],depth-1);
  }
  visit([],5);
  assert.equal(cases,59049);
});

test('shortening an existing program restores aggregate admission without losing other programs', () => {
  const m = memory(), code = '\n'.repeat(MAX_SOURCE_BYTES);
  for (let i = 0; i < 7; i++) saveProgram(m, 'entry-'+i, code, i);
  const before = m.getItem(STORAGE_KEY);
  const incoming = memory();
  saveProgram(incoming, 'new-one', 'a'.repeat(MAX_SOURCE_BYTES), 8);
  saveProgram(incoming, 'new-two', 'b'.repeat(MAX_SOURCE_BYTES), 9);
  saveProgram(incoming, 'new-three', 'c'.repeat(MAX_SOURCE_BYTES), 10);
  const backup = exportPrograms(incoming);
  assert.throws(() => importPrograms(m, backup), /storage limit/);
  assert.equal(m.getItem(STORAGE_KEY), before);
  saveProgram(m, 'entry-0', 'shorter', 11);
  assert.equal(importPrograms(m, backup).imported, 3);
  const records = readPrograms(m);
  assert.equal(records.length, 10);
  assert.equal(records.find(p => p.name === 'entry-0').source, 'shorter');
  for (let i = 1; i < 7; i++)
    assert.equal(records.find(p => p.name === 'entry-'+i).source, code);
});

test('obviously oversized input is rejected before UTF-8 allocation', () => {
  const original=TextEncoder.prototype.encode;
  let calls=0;
  const m=memory();
  saveProgram(m,'existing','safe',1);
  const before=m.getItem(STORAGE_KEY);
  try {
    TextEncoder.prototype.encode=function(value){calls++;return original.call(this,value);};
    assert.throws(()=>saveProgram(m,'huge','x'.repeat(MAX_SOURCE_BYTES+1),2),/64 KiB/);
    assert.throws(()=>decodeBackup(' '.repeat(MAX_BACKUP_BYTES+1)),/512 KiB/);
    assert.equal(calls,0);
    // A smaller number of code units may still exceed the UTF-8 byte limit.
    assert.throws(()=>saveProgram(m,'huge','🚀'.repeat(MAX_SOURCE_BYTES/4+1),2),/64 KiB/);
    assert.equal(calls,1);
    assert.equal(m.getItem(STORAGE_KEY),before);
  } finally { TextEncoder.prototype.encode=original; }
});

test('seeded malformed backup mutations never write or alter a valid library', () => {
  const m=memory();
  saveProgram(m,'existing','preserve me',1);
  const before=m.getItem(STORAGE_KEY);
  const set=m.setItem;
  let writes=0;
  m.setItem=(key,value)=>{writes++;return set(key,value);};
  let seed=0x51a7e,checked=0;
  function next(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;}
  for(let i=0;i<2048;i++){
    const entry={name:'new-'+next().toString(16),source:'🚀\n'+next(),updatedAt:next()};
    const valid={format:BACKUP_FORMAT,programs:[entry]};
    const malformed=[
      ()=>JSON.stringify({...valid,format:'unknown-'+next()}),
      ()=>JSON.stringify({...valid,programs:[entry,{...entry,source:'duplicate'}]}),
      ()=>JSON.stringify({...valid,programs:[{...entry,updatedAt:-1-next()}]}),
      ()=>JSON.stringify({...valid,programs:[{...entry,name:' '+entry.name}]}),
      ()=>JSON.stringify({...valid,programs:[{...entry,source:{value:entry.source}}]}),
      ()=>JSON.stringify({...valid,programs:[null,entry]}),
      ()=>JSON.stringify(valid).slice(0,-1),
      ()=>JSON.stringify({...valid,programs:{0:entry}})
    ];
    const input=malformed[i%malformed.length]();
    for(const onConflict of ['reject','keep','replace']){
      assert.throws(()=>importPrograms(m,input,{onConflict}));
      assert.equal(m.getItem(STORAGE_KEY),before);
      assert.equal(writes,0);
      checked++;
    }
  }
  assert.equal(checked,6144);
});

test('authority marker blocks all legacy mutations but allows inspection and backup',()=>{
  const m=memory();
  saveProgram(m,'existing','preserve',1);
  const before=m.getItem(STORAGE_KEY), backup=exportPrograms(m);
  const incoming=JSON.stringify({format:BACKUP_FORMAT,programs:[{name:'new',source:'x',updatedAt:2}]});
  for(const marker of ['indexeddb','migration-pending','unknown-version','','{corrupt']){
    m.setItem(STORAGE_AUTHORITY_KEY,marker);
    const original=m.setItem;let writes=0;
    m.setItem=(k,v)=>{writes++;return original(k,v);};
    try{
      for(const action of [
        ()=>saveProgram(m,'existing','overwrite',2),
        ()=>saveProgram(m,'new','x',2),
        ()=>deleteProgram(m,'existing'),
        ...['reject','keep','replace'].map(onConflict=>()=>importPrograms(m,incoming,{onConflict}))
      ]) {
        assert.throws(action,/read-only/);
        assert.equal(m.getItem(STORAGE_KEY),before);
        assert.equal(m.getItem(STORAGE_AUTHORITY_KEY),marker);
        assert.equal(writes,0);
      }
      assert.equal(exportPrograms(m),backup);
      assert.equal(readPrograms(m)[0].source,'preserve');
    } finally {m.setItem=original;}
  }
});
test('authority observation at commit rejects late marker and unreadable authority',()=>{
  const raw=JSON.stringify([{name:'existing',source:'preserve',updatedAt:1}]);
  for(const failure of ['late-marker','unavailable']){
    let writes=0,readLibrary=false;
    const m={getItem(key){
      if(key===STORAGE_KEY){readLibrary=true;return raw;}
      assert.equal(key,STORAGE_AUTHORITY_KEY);
      assert.equal(readLibrary,true);
      if(failure==='unavailable')throw Error('authority unavailable');
      return 'pending';
    },setItem(){writes++;}};
    assert.throws(()=>saveProgram(m,'new','x',2),/read-only|authority unavailable/);
    assert.equal(writes,0);
  }
});

test('coordination requires the same exclusive lock and never falls back after a failed request',async()=>{
  let calls=0;
  const action=()=>++calls;
  assert.equal(await withProgramStorageLock(action,{locks:null}),1);
  await assert.rejects(withProgramStorageLock(action,{locks:null,requireLock:true}),/requires Web Locks/);
  const rejecting={request:async(name,options)=>{
    assert.equal(name,STORAGE_WRITE_LOCK);assert.deepEqual(options,{mode:'exclusive'});
    throw Error('denied');
  }};
  await assert.rejects(withProgramStorageLock(action,{locks:rejecting}),/denied/);
  await assert.rejects(withProgramStorageLock(action,{locks:{request:async(n,o,cb)=>cb(null)}}),/unavailable/);
  assert.equal(calls,1);
  const working={request:async(name,options,callback)=>{
    assert.equal(name,STORAGE_WRITE_LOCK);assert.equal(options.mode,'exclusive');
    return callback({name});
  }};
  assert.equal(await withProgramStorageLock(action,{locks:working,requireLock:true}),2);
});

test('aggregate local library size is checked before save or import writes', () => {
  const m = memory();
  const source = 'a'.repeat(MAX_SOURCE_BYTES);
  for (let i = 0; i < 15; i++) saveProgram(m, 'large-' + i, source, i);
  const before = m.getItem(STORAGE_KEY);
  assert.ok(before.length < MAX_STORAGE_CODE_UNITS);
  assert.equal(readPrograms(m).length, 15);
  assert.throws(() => saveProgram(m, 'too-large', source, 16), /storage limit/);
  assert.equal(m.getItem(STORAGE_KEY), before);
  const incoming = memory();
  saveProgram(incoming, 'incoming-one', source, 1);
  saveProgram(incoming, 'incoming-two', source, 2);
  assert.throws(() => importPrograms(m, exportPrograms(incoming)), /storage limit/);
  assert.equal(m.getItem(STORAGE_KEY), before);
  assert.equal(readPrograms(m).length, 15);
  deleteProgram(m, 'large-0');
  saveProgram(m, 'replacement', source, 17);
  assert.equal(readPrograms(m).length, 15);
});

test('serialized size accounts for JSON escaping and preserves the prior library', () => {
  const m = memory();
  const source = '\n'.repeat(MAX_SOURCE_BYTES);
  for (let i = 0; i < 7; i++) saveProgram(m, 'entry-' + i, source, i);
  const before = m.getItem(STORAGE_KEY);
  assert.throws(() => saveProgram(m, 'over-limit', source, 8), /storage limit/);
  assert.equal(m.getItem(STORAGE_KEY), before);
  assert.equal(readPrograms(m).length, 7);
  saveProgram(m, 'entry-0', 'shorter', 9);
  saveProgram(m, 'new-entry', source, 10);
  assert.equal(readPrograms(m).length, 8);
});
