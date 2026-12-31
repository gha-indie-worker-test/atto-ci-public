import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCases, requireNormalExit, requireCompileRejection } from '../bin/binding-runner-admission.mjs';
const good = {id:'valid',path:'fixtures/bindings/pass/valid.atto',kind:'pass',expected_exit:42};
const bad = {id:'reject',path:'fixtures/bindings/fail/reject.atto',kind:'fail',expected_error:'E_CONST'};
test('valid nonempty registry',()=>assert.doesNotThrow(()=>validateCases([good,bad])));
test('invalid registries are rejected',()=>{
  for (const cases of [[],null,[null],[good,good],[good,{...bad,path:good.path}],
    [{...good,id:'../escape'}],[{...good,path:'fixtures/../x.atto'}],
    [{...good,kind:'skip'}],[{...good,expected_exit:NaN}],
    [{...good,expected_error:'E_X'}],[{...bad,expected_exit:0}],[{...bad,expected_error:''}]])
    assert.throws(()=>validateCases(cases));
});
test('compiler must exit normally',()=>{
  for (const run of [{status:null,signal:'SIGKILL'},{status:null},{status:1,error:new Error('timeout')},{status:1,signal:'SIGTERM'}])
    assert.throws(()=>requireNormalExit(run));
  assert.doesNotThrow(()=>requireNormalExit({status:1,signal:null}));
  assert.doesNotThrow(()=>requireNormalExit({status:0,signal:null}));
});
test('negative compiler evidence requires source, position, exact code and exit 1',()=>{
  const source="/repo/fixtures/bindings/fail/demo.atto";
  const correct={"status":1,"signal":null,"stderr":"/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST: runtime expression\n"};
  assert.doesNotThrow(()=>requireCompileRejection(correct,'E_CONST',source));
  for(const run of [
  {
    "status": 2,
    "signal": null,
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST: runtime expression\n"
  },
  {
    "status": 101,
    "signal": null,
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST: runtime expression\n"
  },
  {
    "status": null,
    "signal": "SIGABRT",
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST: runtime expression\n"
  },
  {
    "status": 1,
    "signal": null,
    "stderr": "warning: E_CONST"
  },
  {
    "status": 1,
    "signal": null,
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 5:2: E_OTHER: wanted E_CONST"
  },
  {
    "status": 1,
    "signal": null,
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST_OVERFLOW: overflow"
  },
  {
    "status": 1,
    "signal": null,
    "stderr": "/wrong.atto: 5:2: E_CONST: wrong file"
  },
  {
    "status": 1,
    "signal": null,
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST: runtime expression\nthread panicked\n"
  },
  {
    "status": 1,
    "signal": null,
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 0:0: E_CONST: bad position"
  },
  {
    "status": 1,
    "signal": null,
    "stderr": "/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST: runtime expression\n/repo/fixtures/bindings/fail/demo.atto: 5:2: E_CONST: runtime expression\n"
  }
]) assert.throws(()=>requireCompileRejection(run,'E_CONST',source));
});
