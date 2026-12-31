import test from 'node:test';
import assert from 'node:assert/strict';
import {qualifiesUnresolvedName as qualifies, qualifiesUnresolvedNameJsonl as wireQualifies} from '../src/compiler-diagnostics-v1.mjs';
const file = 'src/main.atto', source = '// é\r\nmissing';
const startByte = Buffer.byteLength('// é\r\n'), endByte = startByte + 7;
const primary = {file,startByte,endByte};
const record = {schemaVersion:1,code:'ATTO-E-NAME-UNRESOLVED',severity:'error',
  phase:'resolve',message:"Cannot resolve name 'missing'.",subject:'missing',
  primary,related:[],fixes:[]};
const candidate = {source,file,expected:{subject:'missing',startByte,endByte},
  records:[record],exitCode:1,artifactPublished:false,diagnosticsComplete:true};
const withRecord = changes => ({...candidate,records:[{...record,...changes}]});
test('exact primary identity passes regardless of wording',()=>{
  assert.equal(qualifies(candidate),true);
  assert.equal(qualifies(withRecord({message:"Nombre no definido: missing"})),true);
});
for (const [name,input] of Object.entries({
  warning:withRecord({severity:'warning'}),
  wrongCode:withRecord({code:'ATTO-E-TYPE-MISMATCH',phase:'type'}),
  wrongPhase:withRecord({phase:'parse'}),
  wrongSubject:withRecord({subject:'other'}),
  wrongCase:withRecord({subject:'Missing'}),
  substring:withRecord({subject:'miss'}),
  wrongFile:withRecord({primary:{...primary,file:'other.atto'}}),
  absolutePath:{...candidate,file:'/src/main.atto'},
  traversal:{...candidate,file:'src/../main.atto'},
  wrongOffset:withRecord({primary:{...primary,startByte:startByte-1}}),
  splitUTF8:withRecord({primary:{...primary,startByte:4}}),
  outsideSource:withRecord({primary:{...primary,endByte:999}}),
  reversedSpan:withRecord({primary:{...primary,startByte:endByte,endByte:startByte}}),
  wrongExpectedSpan:{...candidate,expected:{...candidate.expected,startByte:startByte-1}},
  missingPrimary:withRecord({primary:null}),
  wrongVersion:withRecord({schemaVersion:2}),
  emptyMessage:withRecord({message:' '}),
  escapeMessage:withRecord({message:'bad\x1b[31m'}),
  oversizedMessage:withRecord({message:'a'.repeat(4097)}),
  malformedRelated:withRecord({related:[{span:{...primary,endByte:999},message:'note'}]}),
  unsupportedFixes:withRecord({fixes:[{}]}),
  successfulExit:{...candidate,exitCode:0},
  missingExit:{...candidate,exitCode:null},
  signal:{...candidate,signal:'SIGKILL'},
  spawnFailure:{...candidate,processError:'ENOENT'},
  publishedArtifact:{...candidate,artifactPublished:true},
  unknownArtifact:{...candidate,artifactPublished:undefined},
  incomplete:{...candidate,diagnosticsComplete:false},
  noRecords:{...candidate,records:[]},
  extraError:{...candidate,records:[record,record]},
  oversizedStream:{...candidate,records:Array(257).fill(record)},
  unsupported:{...candidate,records:[record,{...record,code:'ATTO-E-CAPABILITY-UNSUPPORTED',phase:'capability'}]},
  internal:{...candidate,records:[record,{...record,code:'ATTO-E-INTERNAL',phase:'internal'}]},
  io:{...candidate,records:[record,{...record,code:'ATTO-E-IO',phase:'io'}]},
  secondaryOnly:withRecord({subject:'other',related:[{span:primary,message:'missing'}]})
})) test('reject '+name,()=>assert.equal(qualifies(input),false));
test('valid related note and warning cannot replace the primary error',()=>{
  const warning={...record,severity:'warning',message:'Additional diagnostic'};
  assert.equal(qualifies({...candidate,records:[warning,record]}),true);
  assert.equal(qualifies({...candidate,records:[warning]}),false);
});
test('bounded exhaustive perturbation of primary range and subject',()=>{
  let accepted=0, cases=0;
  for(let start=0;start<=endByte+1;start++)
    for(let end=0;end<=endByte+1;end++)
      for(const subject of ['missing','Missing','other']){
        const ok=qualifies(withRecord({primary:{file,startByte:start,endByte:end},subject}));
        assert.equal(ok,start===startByte && end===endByte && subject==='missing');
        accepted+=Number(ok); cases++;
      }
  assert.equal(accepted,1);
  assert.equal(cases,3*(endByte+2)**2);
});

test('strict wire admission, independent of stdout and parsed-record claims',()=>{
  const line=JSON.stringify(record);
  const run=stderrBytes=>wireQualifies({...candidate,stderrBytes});
  assert.equal(run(Buffer.from(line+'\n')),true);
  for(const bad of [
    line, line+'\r\n', '\ufeff'+line+'\n',
    line.replace('"schemaVersion":1','"schemaVersion":1.00000000000000001')+'\n',
    line.replace('"schemaVersion":1','"schemaVersion":1e0')+'\n',
    line.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')+'\n',
    line.replace('"subject":"missing"','"subject":"other","subj\\u0065ct":"missing"')+'\n',
    line.replace('"startByte":'+startByte,'"startByte":'+startByte+'.00000000000000001')+'\n',
    line.replace('"related":[]','"related":[],"payload":"secret"')+'\n',
    line.replace('"fixes":[]','"fixes":[],"unknown":true')+'\n',
    line.replace('"message":','"message":"\\ud800","oldMessage":')+'\n',
    line+'\n'+line+'\n'
  ])assert.equal(run(Buffer.from(bad)),false,bad);
  assert.equal(run(Buffer.from([0xff,10])),false);
  assert.equal(wireQualifies({...candidate,stderrBytes:Buffer.alloc(0),stdout:line}),false);
});
test('bounded Cartesian admission model: each independent predicate is mandatory',()=>{
  let count=0, accepted=0;
  for(const exitCode of [0,1,null])
  for(const signal of [null,'SIGKILL'])
  for(const processError of [null,'ENOENT'])
  for(const artifactPublished of [false,true,undefined])
  for(const diagnosticsComplete of [false,true])
  for(const severity of ['error','warning'])
  for(const subject of ['missing','other'])
  for(const framing of ['valid','truncated','duplicate']){
    const line=JSON.stringify({...record,severity,subject});
    const raw=framing==='valid'?line+'\n':framing==='truncated'?line:line.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')+'\n';
    const result=wireQualifies({...candidate,exitCode,signal,processError,artifactPublished,diagnosticsComplete,stderrBytes:Buffer.from(raw)});
    const expected=exitCode===1&&signal===null&&processError===null&&artifactPublished===false&&diagnosticsComplete&&severity==='error'&&subject==='missing'&&framing==='valid';
    assert.equal(result,expected);
    count++;accepted+=Number(result);
  }
  assert.equal(count,864);
  assert.equal(accepted,1);
});

test('direct semantic coordinates and logical file IDs match canonical byte budget',()=>{
  const source='missing',expected={subject:source,startByte:0,endByte:7};
  const run=(file,primaryStart=0,expectedStart=0)=>{
    const primary={file,startByte:primaryStart,endByte:7};
    return qualifies({...candidate,source,file,expected:{...expected,startByte:expectedStart},
      records:[{...record,primary}]});
  };
  for(const [file,ok] of [
    ['x'.repeat(507)+'.atto',true],
    ['x'.repeat(508)+'.atto',false],
    ['é'.repeat(253)+'x.atto',true],
    ['é'.repeat(254)+'.atto',false],
    ['😀'.repeat(126)+'x.atto',true],
    ['😀'.repeat(127)+'.atto',false],
    ['bad\ud800.atto',false],
    ['bad\udc00.atto',false],
    ['src/../main.atto',false],
    ['src/main.atto',true]
  ])assert.equal(run(file),ok,JSON.stringify(file));
  assert.equal(run('main.atto',-0,0),false);
  assert.equal(run('main.atto',0,-0),false);
  assert.equal(run('main.atto',-0,-0),false);
  assert.equal(run('main.atto',0,0),true);
});
