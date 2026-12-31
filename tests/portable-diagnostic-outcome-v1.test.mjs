import test from 'node:test';
import assert from 'node:assert/strict';
import {positiveProcessOK,negativeProcessOK} from '../src/portable-diagnostic-outcome-v1.mjs';

test('exhaustive bounded process outcome classification',()=>{
  let cases=0,positive=0,negative=0;
  for(const exitCode of [0,1,2,3,101,255,null,undefined,'1',-1])
  for(const signal of [null,'SIGKILL',undefined])
  for(const processError of [null,'ENOENT',undefined])
  for(const diagnosticsComplete of [true,false,undefined])
  for(const artifactPublished of [false,true,undefined])
  for(const stdoutEmpty of [true,false,undefined])
  for(const stderrBytes of [new Uint8Array(0),new Uint8Array([10]),new Uint8Array(1048577),null]){
    const p={exitCode,signal,processError,diagnosticsComplete,artifactPublished,stdoutEmpty,stderrBytes};
    const integrity=signal===null&&processError===null&&diagnosticsComplete===true&&artifactPublished===false&&stdoutEmpty===true&&stderrBytes instanceof Uint8Array&&stderrBytes.length<=1048576;
    const good=positiveProcessOK(p),bad=negativeProcessOK(p);
    assert.equal(good,integrity&&exitCode===0&&stderrBytes.length===0);
    assert.equal(bad,integrity&&exitCode===1&&stderrBytes.length===1);
    assert.equal(good&&bad,false);
    cases++;positive+=Number(good);negative+=Number(bad);
  }
  assert.deepEqual({cases,positive,negative},{cases:9720,positive:1,negative:1});
});
test('missing observations never qualify',()=>{
  for(const p of [null,undefined,{},false]) {
    assert.equal(positiveProcessOK(p),false);
    assert.equal(negativeProcessOK(p),false);
  }
});
