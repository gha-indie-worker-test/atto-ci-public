import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyJs} from '../tools/run-future-first-select-js.mjs';

test('semantic receipt requires category match and executed paired positive',()=>{
 const good='executed_expected_value';
 for(const [expect,message] of [
  ['Future-to-value','Future-to-value: select produces a Future'],
  ['unused-select-future','unused-select-future: await or store the select Future'],
  ['incompatible-arm-result','incompatible-arm-result: closed scalar body requires int'],
  ['retired-nb-select','retired nb select; use select or await select']
 ]){
  const c={expect:{reject:expect}},observed={kind:'rejected',diagnostic:'E_COUNTED_READY_PROFILE: '+message+' at 2:3'};
  assert.equal(classifyJs(c,observed,good),'rejected_expected_diagnostic');
  assert.equal(classifyJs(c,observed,'positive_rejected'),'unqualified_no_paired_control');
  for(const diagnostic of ['E_COUNTED_READY_PROFILE: unsupported statement '+message,'generic '+observed.diagnostic,'E_COUNTED_READY_PROFILE: unrelated: '+message]){
   assert.equal(classifyJs(c,{kind:'rejected',diagnostic},good),'rejected_needs_diagnostic_review');
  }
  assert.equal(classifyJs(c,{kind:'emitted'},good),'negative_not_rejected');
 }
 assert.equal(classifyJs({expect:{reject:'detached-arm-value-return'}},{kind:'rejected',diagnostic:'E_COUNTED_READY_PROFILE: detached-arm-value-return:'},good),'rejected_needs_diagnostic_review');
 assert.equal(classifyJs({expect:{reject:'toString'}},{kind:'rejected',diagnostic:'anything'},good),'rejected_needs_diagnostic_review');
});
