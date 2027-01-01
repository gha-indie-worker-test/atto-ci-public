import test from 'node:test';
import assert from 'node:assert/strict';
import {captureOperation,planMutation,encodeLibraryBackup,encodeLibraryBackupParts,planLegacyRecovery,createLegacyObservationFence,createBackupManifest,verifyBackupManifest,createEditorLibrarySession,readProgramLibraryForRecovery,readDraftSnapshot,planDraftMutation,inspectProgramLibraryActivation,decodeStorageAuthority,planStorageCutover,decodeRecoveryBundle,previewRecoveryBundle,MAX_RECOVERY_BUNDLE_BYTES} from '../src/program-library-idb.js';
const names=['A','B','C'], values=['','🚀'];
const entry=(name,source,updatedAt=1)=>({name,source,updatedAt});
const backup=programs=>JSON.stringify({format:'atto.playground.programs.v1',programs});
function* states(prefix=[],limit=3) {
  yield prefix;
  if(prefix.length===limit)return;
  for(const name of names) if(!prefix.some(p=>p.name===name))
    for(const source of values) yield* states([...prefix,entry(name,source)],limit);
}
function oracle(programs,op,expected) {
  const map=new Map(programs.map(p=>[p.name,p]));
  if(op.kind!=='create'&&expected!==5)return null;
  if(op.kind==='import') {
    const incoming=JSON.parse(op.backup).programs;
    if(op.onConflict==='reject'&&incoming.some(p=>map.has(p.name)))return null;
    const merged=new Map();
    for(const p of incoming)if(op.onConflict!=='keep'||!map.has(p.name))merged.set(p.name,p);
    for(const [name,p] of map)if(!merged.has(name))merged.set(name,p);
    return [...merged.values()];
  }
  const present=map.has(op.name);
  if(op.kind==='create'?present:!present)return null;
  const old=map.get(op.name);
  if(op.kind==='rename'&&map.has(op.newName))return null;
  map.delete(op.name);
  if(op.kind==='delete')return [...map.values()];
  const p=op.kind==='rename'?entry(op.newName,old.source,op.updatedAt):entry(op.name,op.source,op.updatedAt);
  return [p,...map.values()];
}
test('bounded mutation planning refines ordered-map reference model',()=>{
  const operations=[];
  for(const name of names){
    for(const source of values)for(const kind of ['create','replace'])operations.push({kind,name,source,updatedAt:2});
    operations.push({kind:'delete',name});
    for(const newName of names)if(newName!==name)operations.push({kind:'rename',name,newName,updatedAt:2});
  }
  for(const incoming of states([],2))for(const onConflict of ['reject','keep','replace'])
    operations.push({kind:'import',backup:backup(incoming),onConflict});
  let count=0,accepted=0,rejected=0,initial=0;
  for(const programs of states()){
    initial++;
    const record=Object.freeze({revision:5,raw:JSON.stringify(programs),legacy:'a'.repeat(64)});
    const before=JSON.stringify(record);
    for(const op of operations)for(const rev of [4,5]){
      const captured=captureOperation(op),expected=oracle(programs,op,rev);
      if(expected===null){assert.throws(()=>planMutation(record,captured,rev),/revision conflict/);rejected++;}
      else{
        const result=planMutation(record,captured,rev);
        assert.deepEqual(JSON.parse(result.raw),expected);
        assert.equal(result.revision,6);
        assert.equal(result.legacy,record.legacy);
        assert.equal(new Set(expected.map(p=>p.name)).size,expected.length);
        accepted++;
      }
      assert.equal(JSON.stringify(record),before);
      count++;
    }
  }
  assert.equal(initial,79);
  assert.equal(count,18012);
  assert.equal(accepted+rejected,count);
  console.log(JSON.stringify({initial,count,accepted,rejected}));
});

test('selected backup export is bounded, lossless and read-only',()=>{
  const programs=Array.from({length:7},(_,i)=>entry('P'+i,'\n'.repeat(65536)));
  const record=Object.freeze({revision:7,raw:JSON.stringify(programs),legacy:'b'.repeat(64)});
  const before=JSON.stringify(record);
  assert.throws(()=>encodeLibraryBackup(record),/Backup exceeds 512 KiB/);
  const selected=encodeLibraryBackup(record,['P6','P0','P3']);
  assert.deepEqual(JSON.parse(selected).programs,[programs[0],programs[3],programs[6]]);
  assert.ok(new TextEncoder().encode(selected).length<=524288);
  const incoming=captureOperation({kind:'import',backup:selected});
  const empty={revision:0,raw:'[]',legacy:'a'.repeat(64)};
  assert.deepEqual(JSON.parse(planMutation(empty,incoming,0).raw),JSON.parse(selected).programs);
  assert.throws(()=>encodeLibraryBackup(record,['missing']),/Selected saved program not found/);
  assert.throws(()=>encodeLibraryBackup(record,['P0','P0']),/Invalid program library/);
  assert.throws(()=>encodeLibraryBackup(record,[42]),/Invalid program library/);
  assert.deepEqual(JSON.parse(encodeLibraryBackup(record,[])).programs,[]);
  assert.equal(JSON.stringify(record),before);
});
test('planner fails closed at revision and entry capacity boundaries',()=>{
  const record={revision:5,raw:JSON.stringify(Array.from({length:30},(_,i)=>entry('P'+i,'x'))),legacy:'c'.repeat(64)};
  const before=JSON.stringify(record);
  assert.throws(()=>planMutation(record,captureOperation({kind:'create',name:'extra',source:'x',updatedAt:2}),5),/Invalid program library/);
  assert.throws(()=>planMutation({...record,revision:Number.MAX_SAFE_INTEGER},captureOperation({kind:'delete',name:'P0'}),Number.MAX_SAFE_INTEGER),/revision exhausted/);
  assert.equal(JSON.stringify(record),before);
  const valid=planMutation(record,captureOperation({kind:'rename',name:'P0',newName:'renamed',updatedAt:2}),5);
  assert.equal(JSON.parse(valid.raw).length,30);
  assert.equal(valid.revision,6);
});

test('every bounded ordered library and selected subset roundtrips through portable backup',()=>{
  let checked=0;
  for(const programs of states()){
    const record=Object.freeze({revision:5,raw:JSON.stringify(programs),legacy:'d'.repeat(64)});
    const before=JSON.stringify(record);
    for(let mask=0;mask<2**programs.length;mask++){
      const expected=programs.filter((_,i)=>mask & (1<<i));
      const selection=expected.map(p=>p.name).reverse();
      const encoded=encodeLibraryBackup(record,selection);
      assert.deepEqual(JSON.parse(encoded).programs,expected);
      const imported=planMutation({revision:0,raw:'[]',legacy:'e'.repeat(64)},
        captureOperation({kind:'import',backup:encoded}),0);
      assert.deepEqual(JSON.parse(imported.raw),expected);
      assert.equal(imported.revision,1);
      assert.equal(JSON.stringify(record),before);
      checked++;
    }
  }
  assert.equal(checked,493);
  console.log(JSON.stringify({selectedBackupRoundtrips:checked}));
});

test('legacy recovery refines bounded merge and compare-and-swap oracle',()=>{
  const oldHash='a'.repeat(64),newHash='b'.repeat(64),wrongHash='c'.repeat(64);
  let checked=0,accepted=0,rejected=0;
  for(const programs of states())for(const incoming of states([],2)){
    const record=Object.freeze({revision:5,raw:JSON.stringify(programs),legacy:oldHash});
    const before=JSON.stringify(record);
    for(const onConflict of ['reject','keep','replace'])
      for(const expectedRevision of [4,5])
        for(const expectedLegacy of [wrongHash,oldHash])
          for(const fingerprint of [oldHash,newHash]){
            const confirmation={onConflict,expectedRevision,expectedLegacy};
            const expected=expectedLegacy===oldHash&&fingerprint!==oldHash
              ? oracle(programs,{kind:'import',backup:backup(incoming),onConflict},expectedRevision) : null;
            if(expected===null){
              assert.throws(()=>planLegacyRecovery(record,incoming,fingerprint,confirmation),/conflict/);
              rejected++;
            } else {
              const actual=planLegacyRecovery(record,incoming,fingerprint,confirmation);
              assert.deepEqual(JSON.parse(actual.raw),expected);
              assert.equal(actual.revision,6);
              assert.equal(actual.legacy,newHash);
              assert.equal(actual.legacyEpoch,6);
              assert.throws(()=>planLegacyRecovery(actual,incoming,fingerprint,confirmation),/conflict/);
              accepted++;
            }
            assert.equal(JSON.stringify(record),before);
            checked++;
          }
  }
  assert.equal(checked,58776);
  assert.equal(accepted+rejected,checked);
  console.log(JSON.stringify({legacyRecoveryCases:checked,accepted,rejected}));
});

test('legacy epochs are monotonic even when a previously observed fingerprint recurs',()=>{
  const oldHash='a'.repeat(64),newHash='b'.repeat(64);
  const initial={revision:5,raw:JSON.stringify([entry('A','original')]),legacy:oldHash,legacyEpoch:0};
  const changed=planLegacyRecovery(initial,[entry('B','old tab')],newHash,
    {expectedLegacy:oldHash,expectedRevision:5,onConflict:'keep'});
  assert.equal(changed.legacyEpoch,6);
  const ordinary=planMutation(changed,captureOperation({kind:'create',name:'C',source:'x',updatedAt:7}),6);
  assert.equal(ordinary.legacyEpoch,6);
  const reverted=planLegacyRecovery(ordinary,[entry('A','original')],oldHash,
    {expectedLegacy:newHash,expectedRevision:7,onConflict:'keep'});
  assert.equal(reverted.legacy,initial.legacy);
  assert.equal(reverted.legacyEpoch,8);
  assert.notEqual(reverted.legacyEpoch,initial.legacyEpoch);
  for(const epoch of [-1,1.5,9,Number.NaN]){
    assert.throws(()=>planMutation({...reverted,legacyEpoch:epoch},
      captureOperation({kind:'create',name:'D',source:'x',updatedAt:9}),8),/Invalid program library/);
  }
});

test('live legacy observation fence refines sticky mismatch semantics',()=>{
  const alphabet=[null,'[]','[ ]',undefined,'throw'];
  let cases=0,fenced=0;
  for(const expected of [null,'[]','[ ]'])
    for(const a of alphabet)for(const b of alphabet)for(const c of alphabet)
      for(const d of alphabet)for(const e of alphabet){
        let observed,reads=0,allowed=true;
        const verify=createLegacyObservationFence(expected,()=>{
          reads++;
          if(observed==='throw')throw Error('storage unavailable');
          return observed;
        });
        for(observed of [a,b,c,d,e]){
          const wasAllowed=allowed,priorReads=reads;
          allowed=allowed&&observed===expected;
          assert.equal(verify(),allowed);
          assert.equal(reads-priorReads,wasAllowed?1:0);
        }
        cases++;
        if(!allowed)fenced++;
      }
  assert.equal(cases,9375);
  assert.equal(fenced,9372);
  assert.equal(createLegacyObservationFence(null)(),true);
  assert.throws(()=>createLegacyObservationFence(null,'not a reader'),/Invalid program library/);
  console.log(JSON.stringify({liveLegacyObservationHistories:cases,fenced}));
});

test('complete backup parts preserve exact source order and revision across bounded partitions',()=>{
  const sources=['','x'.repeat(65536),'\n'.repeat(65536),'🚀'.repeat(16384)];
  let cases=0,split=0;
  for(let len=0;len<=7;len++){
    // Enumerate all four source encodings for up to seven records.
    // Limit total work by using every length-four pattern, repeated cyclically.
    for(let mask=0;mask<(len===0?1:4**Math.min(len,4));mask++){
      const programs=Array.from({length:len},(_,i)=>entry('P'+i,sources[(mask>>((i%4)*2))&3]));
      const raw=JSON.stringify(programs);
      if(raw.length>1048576)continue;
      const record=Object.freeze({revision:17,raw,legacy:'a'.repeat(64)});
      const result=encodeLibraryBackupParts(record);
      assert.equal(result.revision,17);
      assert.ok(result.parts.length>=1);
      assert.ok(result.parts.every(part=>new TextEncoder().encode(part).length<=524288));
      const restored=result.parts.flatMap(part=>captureOperation({kind:'import',backup:part}).programs);
      assert.deepEqual(restored,programs);
      assert.equal(record.raw,raw);
      // Every nonfinal part is maximal under the contiguous greedy policy.
      for(let i=0;i<result.parts.length-1;i++){
        const first=JSON.parse(result.parts[i]).programs;
        const following=JSON.parse(result.parts[i+1]).programs;
        assert.ok(following.length>0);
        const joined=JSON.stringify({format:'atto.playground.programs.v1',programs:[...first,following[0]]},null,2)+'\n';
        assert.ok(new TextEncoder().encode(joined).length>524288);
      }
      if(result.parts.length>1)split++;
      cases++;
    }
  }
  assert.equal(cases,1109);
  assert.ok(split>0);
  console.log(JSON.stringify({completeBackupPartitions:cases,split}));
});

test('multipart import refines the ordered-map oracle for every bounded partition',()=>{
  let checked=0,accepted=0,rejected=0;
  for(const programs of states())for(const incoming of states([],2)){
    const partitions=incoming.length===2
      ? [[backup(incoming)],[backup(incoming.slice(0,1)),backup(incoming.slice(1))]]
      : [[backup(incoming)]];
    const record=Object.freeze({revision:5,raw:JSON.stringify(programs),legacy:'a'.repeat(64),legacyEpoch:3});
    const before=JSON.stringify(record);
    for(const parts of partitions)for(const onConflict of ['reject','keep','replace'])for(const revision of [4,5]){
      const expected=oracle(programs,{kind:'import',backup:backup(incoming),onConflict},revision);
      const captured=captureOperation({kind:'importParts',parts,onConflict});
      if(expected===null){assert.throws(()=>planMutation(record,captured,revision),/revision conflict/);rejected++;}
      else{
        const result=planMutation(record,captured,revision);
        assert.deepEqual(JSON.parse(result.raw),expected);
        assert.equal(result.revision,6);
        assert.equal(result.legacyEpoch,3);
        assert.equal(result.legacy,record.legacy);
        accepted++;
      }
      assert.equal(JSON.stringify(record),before);
      checked++;
    }
  }
  assert.equal(checked,26070);
  assert.equal(accepted+rejected,checked);
  console.log(JSON.stringify({multipartImportCases:checked,accepted,rejected}));
});
test('multipart import validates all parts and restores a large snapshot in one revision',()=>{
  const programs=Array.from({length:7},(_,i)=>entry('P'+i,'\n'.repeat(65536)));
  const record=Object.freeze({revision:17,raw:JSON.stringify(programs),legacy:'a'.repeat(64)});
  const {parts}=encodeLibraryBackupParts(record);
  assert.ok(parts.length>1);
  const empty=Object.freeze({revision:0,raw:'[]',legacy:'b'.repeat(64)});
  const copied=[...parts];
  const captured=captureOperation({kind:'importParts',parts:copied});
  copied.reverse();
  const result=planMutation(empty,captured,0);
  assert.deepEqual(JSON.parse(result.raw),programs);
  assert.equal(result.revision,1);
  for(const bad of [[],[parts[0],parts[0]],[parts[0],backup([])],[parts[0],'not json'],Array(31).fill(backup([]))]){
    assert.throws(()=>captureOperation({kind:'importParts',parts:bad}));
  }
  assert.equal(empty.raw,'[]');
  assert.equal(empty.revision,0);
  const full=Array.from({length:30},(_,i)=>entry('F'+i,'x'));
  assert.throws(()=>captureOperation({kind:'importParts',parts:[backup(full),backup([entry('overflow','x')])]}),/Invalid program library/);
  assert.throws(()=>captureOperation({kind:'importParts',parts:[backup(Array.from({length:5},(_,i)=>entry('A'+i,'\n'.repeat(65536))).slice(0,524289))]}));
});

test('backup manifest verifies ordered complete parts and rejects mismatches',async()=>{
  let valid=0,rejected=0;
  const reject=async(manifest,parts)=>{
    await assert.rejects(verifyBackupManifest(manifest,parts));
    rejected++;
  };
  for(const programs of states()){
    const gaps=Math.max(0,programs.length-1);
    for(let mask=0;mask<2**gaps;mask++){
      const groups=[[]];
      for(let i=0;i<programs.length;i++){
        if(i>0&&(mask&(1<<(i-1))))groups.push([]);
        groups.at(-1).push(programs[i]);
      }
      const parts=groups.map(backup);
      const manifest=await createBackupManifest(5,parts);
      assert.equal(manifest.revision,5);
      assert.equal(manifest.programCount,programs.length);
      assert.deepEqual(await verifyBackupManifest(manifest,parts),programs);
      valid++;
      await reject(manifest,parts.slice(1));
      await reject(manifest,[...parts,parts[0]]);
      await reject({...manifest,programCount:programs.length+1},parts);
      await reject(manifest,[parts[0]+' ',...parts.slice(1)]);
      const changed=structuredClone(manifest);
      changed.parts[0].sha256='0'.repeat(64);
      await reject(changed,parts);
      if(parts.length>1)await reject(manifest,[...parts].reverse());
      const copied=structuredClone(manifest),supplied=[...parts];
      const pending=verifyBackupManifest(copied,supplied);
      copied.parts[0].sha256='0'.repeat(64);
      supplied[0]='bad';
      assert.deepEqual(await pending,programs);
    }
  }
  assert.equal(valid,247);
  assert.equal(rejected,1403);
  console.log(JSON.stringify({manifestValidSets:valid,manifestRejectedSets:rejected}));
});

function* permutations(values){
  if(!values.length){yield [];return;}
  for(let i=0;i<values.length;i++)for(const tail of permutations(values.filter((_,j)=>i!==j)))yield [values[i],...tail];
}
test('editor library session refines monotonic observation under every four-read completion ordering',async()=>{
  let histories=0;
  for(const order of permutations([0,1,2,3])){
    const reads=[],seen=[];
    const session=createEditorLibrarySession({library:{
      read:()=>new Promise(resolve=>reads.push(resolve)),close(){}
    },onChange:s=>{seen.push(s.revision);s.programs.length=0;}});
    const pending=Array.from({length:4},()=>session.refresh());
    let highest=-1;
    const expected=[];
    for(const i of order){
      reads[i]({revision:i,programs:[entry('A',String(i))]});
      if(i>highest){highest=i;expected.push(i);}
      const state=await pending[i];
      assert.equal(state.revision,highest);
      assert.deepEqual(state.programs,[entry('A',String(highest))]);
      state.programs.length=0;
    }
    assert.deepEqual(seen,expected);
    session.close();
    await assert.rejects(session.refresh(),/session closed/);
    histories++;
  }
  assert.equal(histories,24);
});
test('editor session retains loaded revision across notification and acknowledges durable commits',async()=>{
  let state={revision:0,programs:[entry('A','first')]},listener,closed=0;
  const notifications=[],observed=[],errors=[];
  const library={
    read:async()=>structuredClone(state),
    mutate:async(operation,revision)=>{
      observed.push(revision);
      if(revision!==state.revision)throw Error('revision conflict');
      state={revision:state.revision+1,programs:[entry(operation.name,operation.source)]};
      return structuredClone(state);
    },
    close:()=>closed++
  };
  const channel={
    addEventListener:(kind,fn)=>{assert.equal(kind,'message');listener=fn;},
    removeEventListener:(kind,fn)=>{assert.equal(fn,listener);listener=null;},
    postMessage:message=>{notifications.push(message);throw Error('advisory channel unavailable');},
    close:()=>closed++
  };
  const session=createEditorLibrarySession({library,channel,onError:e=>errors.push(e.message)});
  const draft=await session.load('A');
  state={revision:1,programs:[entry('A','peer edit')]};
  listener({data:{revision:999,source:'not trusted'}});
  assert.equal((await session.refresh()).revision,1);
  await assert.rejects(session.commit({kind:'replace',name:'A',source:'stale'},draft.revision),/revision conflict/);
  assert.equal(notifications.length,0);
  const fresh=await session.load('A');
  assert.equal(fresh.program.source,'peer edit');
  assert.equal((await session.commit({kind:'replace',name:'A',source:'fresh'},fresh.revision)).revision,2);
  assert.deepEqual(observed,[0,1]);
  assert.deepEqual(notifications,[{kind:'program-library-changed'}]);
  assert.deepEqual(errors,['advisory channel unavailable']);
  session.close();session.close();
  assert.equal(closed,2);
  assert.equal(listener,null);
});

test('notification coalescing refines the bounded single-read model',async()=>{
  const events=['notify','burst','resolve','reject','close'];
  let histories=0,observations=0;
  for(let code=0;code<5**5;code++){
    let receive,closed=false,active=false,pending=false,started=0,completed=0;
    const reads=[],seen=[],errors=[],expectedSeen=[],expectedErrors=[];
    const session=createEditorLibrarySession({library:{
      read:()=>new Promise((resolve,reject)=>reads.push({resolve,reject})),close(){}
    },channel:{addEventListener:(_,fn)=>{receive=fn;},removeEventListener(){},close(){}},
    onChange:state=>seen.push(state.revision),onError:error=>errors.push(error.message)});
    let number=code;
    for(let step=0;step<5;step++){
      const event=events[number%5];number=Math.floor(number/5);
      if(event==='notify'||event==='burst'){
        const count=event==='burst'?16:1;
        for(let i=0;i<count;i++){
          receive({data:{revision:999}});
          if(!closed){if(active)pending=true;else{active=true;started++;}}
        }
      }else if(event==='close'){
        session.close();closed=true;pending=false;
      }else if(active){
        const read=reads[completed];completed++;
        const revision=completed;
        if(event==='resolve'){
          read.resolve({revision,programs:[]});
          if(!closed)expectedSeen.push(revision);
        }else{
          read.reject(Error('read failed'));
          if(!closed)expectedErrors.push('read failed');
        }
        active=!closed&&pending;pending=false;
        if(active)started++;
      }
      // Flush the finite async continuation chain, not a wall-clock delay.
      for(let i=0;i<6;i++)await Promise.resolve();
      assert.equal(reads.length,started,'history '+code+', event '+step);
      assert.ok(reads.length-completed<=1);
      assert.deepEqual(seen,expectedSeen);
      assert.deepEqual(errors,expectedErrors);
      observations++;
    }
    session.close();
    for(const read of reads.slice(completed))read.resolve({revision:99,programs:[]});
    for(let i=0;i<6;i++)await Promise.resolve();
    assert.deepEqual(seen,expectedSeen);
    assert.deepEqual(errors,expectedErrors);
    histories++;
  }
  assert.equal(histories,3125);
  assert.equal(observations,15625);
  console.log(JSON.stringify({notificationHistories:histories,observations}));
});

test('read-only recovery event refinement rejects invalid and unavailable records',async()=>{
  // Deterministic event double, not an IndexedDB implementation.
  function model(record,scenario){
    const trace=[],request={};
    let tx,read;
    const db={close(){trace.push('close');},transaction(store,mode){
      trace.push([store,mode]);assert.equal(mode,'readonly');
      if(scenario==='wrong-store')throw Error('no store');
      tx={objectStore(){return {get(key){
        assert.equal(key,'current');read={result:structuredClone(record)};
        queueMicrotask(()=>{
          if(scenario==='abort'){tx.error=Error('aborted');tx.onabort();return;}
          read.onsuccess();if(!tx.aborted)queueMicrotask(()=>tx.oncomplete());
        });
        return read;
      }}},abort(){this.aborted=true;queueMicrotask(()=>tx.onabort());}};
      return tx;
    }};
    return {trace,indexedDB:{open(name,version){
      assert.equal(version,1);
      queueMicrotask(()=>{
        if(scenario==='missing'){
          request.transaction={abort(){trace.push('upgrade aborted');queueMicrotask(()=>request.onerror());}};
          request.onupgradeneeded();return;
        }
        if(scenario==='version'){request.error=Error('version mismatch');request.onerror();return;}
        if(scenario==='blocked'){request.onblocked();request.result=db;request.onsuccess();return;}
        request.result=db;request.onsuccess();
      });
      return request;
    }}};
  }
  const valid={revision:4,legacyEpoch:2,legacy:'a'.repeat(64),raw:JSON.stringify([entry('A','42')])};
  const records=[valid,{...valid,legacyEpoch:5},{...valid,raw:'bad'},{...valid,legacy:'bad'},
    undefined,{...valid,revision:-1},{...valid,raw:'[]'},{...valid,legacyEpoch:undefined}];
  let accepted=0,rejected=0;
  for(const scenario of ['normal','missing','wrong-store','version','blocked','abort'])for(const record of records){
    const m=model(record,scenario),before=structuredClone(record);
    if(scenario==='normal'&&[records[0],records[6],records[7]].includes(record)){
      const got=await readProgramLibraryForRecovery({indexedDB:m.indexedDB});
      assert.equal(got.revision,record.revision);
      assert.deepEqual(got.programs,JSON.parse(record.raw));
      assert.deepEqual(await verifyBackupManifest(got.manifest,got.parts),got.programs);
      accepted++;
    }else{await assert.rejects(readProgramLibraryForRecovery({indexedDB:m.indexedDB}));rejected++;}
    assert.deepEqual(record,before);
    if(scenario==='missing')assert.deepEqual(m.trace,['upgrade aborted']);
    else if(scenario==='version')assert.deepEqual(m.trace,[]);
    else if(scenario==='blocked')assert.deepEqual(m.trace,['close']);
    else assert.deepEqual(m.trace,[['library','readonly'],'close']);
  }
  assert.equal(accepted,3);assert.equal(rejected,45);
  console.log(JSON.stringify({recoveryInspectionCases:accepted+rejected,accepted,rejected}));
});


test('draft checkpoint state machine preserves snapshots and rejects stale revisions',()=>{
  const ids=Array.from({length:9},(_,i)=>'00000000-0000-0000-0000-'+String(i).padStart(12,'0'));
  const draft=(id,source='',name='  ')=>({id,source,name,updatedAt:1});
  const put=(record,value,rev=record?.revision??0)=>planDraftMutation(record,{kind:'checkpoint',draft:value},rev);
  let checked=0;
  // Every subset of three drafts, both mutation kinds, both revision choices.
  for(let mask=0;mask<8;mask++){
    const drafts=ids.slice(0,3).filter((_,i)=>mask&(1<<i)).map(id=>draft(id));
    const state={revision:7,drafts};
    const before=JSON.stringify(state);
    for(const id of ids.slice(0,4))for(const kind of ['checkpoint','discard'])for(const revision of [6,7]){
      const op=kind==='checkpoint'?{kind,draft:draft(id,'🚀',' pending ')}:{kind,id};
      const remaining=drafts.filter(d=>d.id!==id);
      if(revision!==7||(kind==='discard'&&remaining.length===drafts.length))
        assert.throws(()=>planDraftMutation(state,op,revision));
      else assert.deepEqual(planDraftMutation(state,op,revision),{revision:8,drafts:kind==='discard'?remaining:[op.draft,...remaining]});
      assert.equal(JSON.stringify(state),before);
      checked++;
    }
  }
  assert.equal(checked,128);
  assert.deepEqual(readDraftSnapshot(undefined),{revision:0,drafts:[]});
  let state;
  for(const id of ids.slice(0,8))state=put(state,draft(id));
  assert.equal(state.revision,8);
  assert.throws(()=>put(state,draft(ids[8])),/capacity reached/);
  assert.throws(()=>put(state,draft(ids[0],'🚀'.repeat(16385))),/Invalid program library/);
  assert.throws(()=>put(state,draft(ids[0],'','x'.repeat(129))),/Invalid program library/);
  assert.throws(()=>put({...state,revision:Number.MAX_SAFE_INTEGER},draft(ids[0])),/revision exhausted/);
  assert.throws(()=>readDraftSnapshot({revision:0,drafts:[draft(ids[0]),draft(ids[0])]}),/Invalid program library/);
  assert.throws(()=>readDraftSnapshot({revision:0,drafts:new Array(1)}),/Invalid program library/);
  const updated=put(state,draft(ids[0],'🚀'.repeat(16384),''));
  assert.equal(updated.drafts.length,8);
  assert.equal(updated.drafts[0].name,'');
  const removed=planDraftMutation(updated,{kind:'discard',id:ids[0]},updated.revision);
  assert.throws(()=>put(removed,draft(ids[0]),updated.revision),/revision conflict/);
  assert.equal(put(removed,draft(ids[8])).drafts.length,8);
  console.log(JSON.stringify({draftCheckpointTransitions:checked}));
});

test('activation preflight classifies legacy, missing and existing stores without mutation',async()=>{
  const raw=JSON.stringify([entry('A','🚀')]);
  const hash=async raw=>{
    const units=raw===null?[]:Array.from({length:raw.length},(_,i)=>raw.charCodeAt(i));
    const bytes=Uint8Array.of(raw===null?0:1,...units.flatMap(u=>[u&255,u>>>8]));
    return Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
  };
  const record={revision:4,legacy:await hash(raw),legacyEpoch:1,raw};
  function fake(scenario,value){
    const trace=[],request={};
    const db={close(){trace.push('close');},transaction(store,mode){
      trace.push([store,mode]);assert.equal(mode,'readonly');
      const tx={objectStore(){return {get(key){
        assert.equal(key,'current');
        const read={result:structuredClone(value)};
        queueMicrotask(()=>{read.onsuccess();if(!tx.aborted)tx.oncomplete();});
        return read;
      }}},abort(){tx.aborted=true;queueMicrotask(()=>tx.onabort());}};
      return tx;
    }};
    return {trace,indexedDB:{open(){queueMicrotask(()=>{
      if(scenario==='missing'){
        request.transaction={abort(){trace.push('abort upgrade');queueMicrotask(()=>request.onerror());}};
        request.onupgradeneeded();return;
      }
      if(scenario==='blocked'){request.onblocked();request.result=db;request.onsuccess();return;}
      if(scenario==='unavailable'){request.error=Error('unavailable');request.onerror();return;}
      request.result=db;request.onsuccess();
    });return request;}}};
  }
  let checked=0;
  for(const scenario of ['missing','existing','incomplete','corrupt','blocked','unavailable'])
    for(const legacyRaw of [raw,null,'[]','{bad']){
      const value=scenario==='incomplete'?undefined:scenario==='corrupt'?{...record,raw:'bad'}:record;
      const m=fake(scenario,value),before=structuredClone(value);
      const options={indexedDB:m.indexedDB,legacyRaw,readLegacy:()=>legacyRaw};
      if(['corrupt','blocked','unavailable'].includes(scenario))
        await assert.rejects(inspectProgramLibraryActivation(options));
      else {
        const got=await inspectProgramLibraryActivation(options);
        assert.equal(got.kind,scenario==='incomplete'?'incomplete-library':legacyRaw==='{bad'?'invalid-legacy':
          scenario==='missing'?'migration-required':legacyRaw===raw?'ready':'legacy-diverged');
        assert.equal(got.legacyProgramCount,legacyRaw==='{bad'?null:legacyRaw===raw?1:0);
        assert.equal('programs' in got,false);
        assert.equal('source' in got,false);
        if(scenario==='existing'){assert.equal(got.revision,4);assert.equal(got.programCount,1);}
      }
      assert.deepEqual(value,before);
      if(scenario==='missing')assert.deepEqual(m.trace,['abort upgrade']);
      else if(scenario==='blocked')assert.deepEqual(m.trace,['close']);
      else if(scenario==='unavailable')assert.deepEqual(m.trace,[]);
      else assert.deepEqual(m.trace,[['library','readonly'],'close']);
      checked++;
    }
  assert.equal(checked,24);
  for(const scenario of ['missing','existing']){
    const m=fake(scenario,record);
    let reads=0;
    await assert.rejects(inspectProgramLibraryActivation({indexedDB:m.indexedDB,legacyRaw:raw,
      readLegacy:()=>reads++===0?raw:'changed'}),/inspect again/);
  }
});

test('cutover planner exhaustively blocks ambiguous or interrupted authority states',()=>{
  const id='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002';
  const fp='a'.repeat(64),different='b'.repeat(64);
  const journal=(phase,legacyFingerprint=fp)=>({version:1,phase,id,legacyFingerprint});
  const cases=[null,JSON.stringify(journal('pending')),JSON.stringify(journal('active')),
    JSON.stringify(journal('pending',different)),JSON.stringify(journal('active',different)),'','{}','null',
    JSON.stringify({...journal('pending'),unexpected:true})];
  let checked=0;
  for(const raw of cases)for(const kind of ['migration-required','ready','invalid-legacy','legacy-diverged','incomplete-library'])
    for(const cutoverId of [null,id,other])for(const revision of [0,1,2])for(const legacyEpoch of [0,1]){
      const observation={kind,cutoverId,revision,legacyEpoch,legacyFingerprint:fp};
      const before=JSON.stringify(observation),actual=planStorageCutover(raw,observation);
      let expected='blocked';
      if(kind==='migration-required'){
        if(raw===null)expected='begin';
        else if(raw===cases[1])expected='resume-create';
      }
      if(kind==='ready'&&cutoverId===id&&legacyEpoch===0){
        if(raw===cases[1]&&revision===0)expected='finalize';
        if(raw===cases[2])expected='open-active';
      }
      assert.equal(actual.kind,expected,JSON.stringify({raw,observation}));
      if(actual.kind==='finalize')assert.deepEqual(actual.journal,journal('active'));
      if(actual.kind==='resume-create'||actual.kind==='open-active')assert.equal(actual.journal.id,id);
      assert.equal(JSON.stringify(observation),before);
      checked++;
    }
  assert.equal(checked,810);
  assert.equal(decodeStorageAuthority(null),null);
  assert.deepEqual(decodeStorageAuthority(cases[1]),journal('pending'));
  for(const raw of cases.slice(5))assert.throws(()=>decodeStorageAuthority(raw));
  const record={revision:0,raw:'[]',legacy:fp,legacyEpoch:0,cutoverId:id};
  const next=planMutation(record,{kind:'create',name:'A',source:'x',updatedAt:1});
  assert.equal(next.cutoverId,id);
  assert.equal(next.revision,1);
  assert.throws(()=>planMutation({...record,cutoverId:'bad'},{kind:'create',name:'A',source:'x',updatedAt:1}));
});

test('recovery bundle preview verifies integrity before reading target revision',async()=>{
  const parts=[backup([entry('A','🚀'),entry('B','text')])];
  const manifest=await createBackupManifest(99,parts);
  const text=JSON.stringify({manifest,parts});
  let reads=0;
  const session={async refresh(){reads++;return {revision:7,programs:[entry('B','existing')]};}};
  assert.deepEqual(await previewRecoveryBundle(text,session),{revision:7,programCount:2,collisions:['B']});
  for(const bad of ['null','[]','{}',JSON.stringify({manifest,parts,extra:true}),
    'x'.repeat(MAX_RECOVERY_BUNDLE_BYTES+1),
    JSON.stringify({manifest:{...manifest,programCount:1},parts}),
    JSON.stringify({manifest,parts:[backup([entry('A','modified'),entry('B','text')]) ]})]){
    await assert.rejects(previewRecoveryBundle(bad,session));
  }
  assert.equal(reads,1);
  assert.deepEqual(decodeRecoveryBundle(text),{manifest,parts});
});
