import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPortablePair} from '../src/portable-diagnostic-process-v1.mjs';
const positive=Buffer.from('pub fnc main(): int {\n  return 42;\n}\n');
const negative=Buffer.from('pub fnc main(): int {\n  return nonexistent_symbol;\n}\n');
const diagnostic={schemaVersion:1,code:'ATTO-E-NAME-UNRESOLVED',severity:'error',phase:'resolve',message:'Cannot resolve name.',subject:'nonexistent_symbol',primary:{file:'unresolved.atto',startByte:31,endByte:49},related:[],fixes:[]};
function run(t,mode,options={}){
  const root=mkdtempSync(join(tmpdir(),'atto-diag-process-test-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const executable=join(root,'fake-compiler');
  const script=`#!${process.execPath}\nconst fs=require('node:fs');const mode=${JSON.stringify(mode)};const record=${JSON.stringify(diagnostic)};\n`+String.raw`
const [format,check,file]=process.argv.slice(2);
if(format!=='--diagnostic-format=jsonl'||check!=='--check')process.exit(99);
if(file==='valid.atto'){
  if(mode==='bad_positive')process.exit(1);
  if(mode==='positive_stdout')process.stdout.write('unexpected');
  process.exit(0);
}
if(mode==='timeout'){setInterval(()=>{},1000);return;}
if(mode==='signal'){process.kill(process.pid,'SIGKILL');return;}
if(mode==='artifact')fs.writeFileSync('output.o','unexpected');
if(mode==='mutated_source')fs.writeFileSync(file,'changed');
if(mode==='overflow'){process.stderr.write('x'.repeat(2*1024*1024));process.exitCode=1;return;}
if(mode==='wrong_subject')record.subject='other';
if(mode==='wrong_span')record.primary.startByte++;
if(mode==='capability'){record.code='ATTO-E-CAPABILITY-UNSUPPORTED';record.phase='capability';}
const line=JSON.stringify(record);
if(mode==='stdout_only')process.stdout.write(line+'\n');
else if(mode==='truncated')process.stderr.write(line);
else if(mode==='duplicate')process.stderr.write(line.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')+'\n');
else process.stderr.write(line+'\n');
process.exitCode=mode==='zero_exit'?0:mode==='usage_exit'?2:mode==='crash_exit'?101:1;
`;
  writeFileSync(executable,script,{mode:0o700});
  return runPortablePair({executable,expectedExecutableSha256:createHash('sha256').update(script).digest('hex'),positive,negative,timeoutMs:1000,...options});
}
// These are controlled host subprocesses, never Atto compiler evidence.
test('accept paired process evidence but never claim authenticated backend qualification',t=>{
  const r=run(t,'good');assert.equal(r.qualified,true);assert.equal(r.scope,'LOCAL_CHECK_ONLY_UNATTESTED');
});
for(const mode of ['bad_positive','positive_stdout','artifact','mutated_source','wrong_subject','wrong_span','capability','stdout_only','truncated','duplicate','zero_exit','usage_exit','crash_exit','timeout','signal','overflow'])test('reject '+mode,t=>assert.equal(run(t,mode).qualified,false));
test('reject wrong fixture and executable hashes before execution',t=>{
  assert.throws(()=>run(t,'good',{positive:Buffer.from('bad')}),/FIXTURE_MISMATCH/);
  assert.throws(()=>run(t,'good',{expectedExecutableSha256:'0'.repeat(64)}),/EXECUTABLE_MISMATCH/);
});
