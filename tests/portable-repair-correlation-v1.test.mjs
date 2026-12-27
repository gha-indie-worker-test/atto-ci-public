import test from 'node:test';
import assert from 'node:assert/strict';
import {correlatePortableRepair as correlate} from '../src/portable-repair-correlation-v1.mjs';
const id=n=>n.repeat(64);
const expected={originalSha256:id('a'),proposedSha256:id('b'),compilerSha256:id('c'),configurationSha256:id('d'),currentSourceSha256:id('a')};
const preview={schema:'atto.portable-fix-preview.v1',originalSha256:id('a'),proposedSha256:id('b'),canApply:false,verifiedApplicability:false,requiresCompilerRecheck:true,requiresFreshSourceCheck:true};
const observation=(sourceSha256,exitCode)=>({sourceSha256,compilerSha256:id('c'),configurationSha256:id('d'),exitCode,signal:null,processError:null,diagnosticsComplete:true,artifactPublished:false,stdoutEmpty:true,stderrBytes:exitCode===0?0:42});
const before=observation(id('a'),1),after=observation(id('b'),0);
const request={expected,preview,before,after};
test('correlates only declared outcomes, never application authority',()=>{
  assert.equal(correlate(request),'DECLARED_ACCEPTED');
  assert.equal(correlate({...request,after:observation(id('b'),1)}),'DECLARED_REJECTED');
  for(const [key,value] of [['currentSourceSha256',id('e')],['proposedSha256',id('a')],['compilerSha256',id('0')],['configurationSha256','']])
    assert.equal(correlate({...request,expected:{...expected,[key]:value}}),'NOT_VERIFIED');
  for(const [key,value] of [['canApply',true],['verifiedApplicability',true],['requiresCompilerRecheck',false],['requiresFreshSourceCheck',false],['proposedSha256',id('e')]])
    assert.equal(correlate({...request,preview:{...preview,[key]:value}}),'NOT_VERIFIED');
  assert.equal(correlate({...request,before:after,after:before}),'NOT_VERIFIED');
});
test('bounded observation census and phase separation',()=>{
  let cases=0,accepted=0,rejected=0;
  for(const side of ['before','after'])
  for(const exitCode of [0,1,2,101,null])
  for(const signal of [null,'SIGKILL'])
  for(const processError of [null,'ENOENT'])
  for(const diagnosticsComplete of [true,false])
  for(const artifactPublished of [false,true])
  for(const stdoutEmpty of [true,false])
  for(const stderrBytes of [0,42,1048576,1048577,-0])
  for(const identity of [true,false]){
    const p={...request[side],exitCode,signal,processError,diagnosticsComplete,artifactPublished,stdoutEmpty,stderrBytes,compilerSha256:identity?id('c'):id('e')};
    const healthy=signal===null&&processError===null&&diagnosticsComplete&&!artifactPublished&&stdoutEmpty&&identity;
    const sourceReject=healthy&&exitCode===1&&(stderrBytes===42||stderrBytes===1048576);
    const sourceAccept=healthy&&exitCode===0&&Object.is(stderrBytes,0);
    const want=side==='before'?(sourceReject?'DECLARED_ACCEPTED':'NOT_VERIFIED'):
      sourceReject?'DECLARED_REJECTED':sourceAccept?'DECLARED_ACCEPTED':'NOT_VERIFIED';
    const actual=correlate({...request,[side]:p});
    assert.equal(actual,want);cases++;accepted+=actual==='DECLARED_ACCEPTED';rejected+=actual==='DECLARED_REJECTED';
  }
  assert.deepEqual({cases,accepted,rejected},{cases:3200,accepted:3,rejected:2});
});
