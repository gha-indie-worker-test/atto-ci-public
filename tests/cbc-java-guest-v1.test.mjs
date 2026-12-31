import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {observe} from './cbc-java-guest-v1.mjs';
import {targets} from './cbc-progressive-v1.mjs';

const {request} = targets()[0];
const ok = {status:0,stdout:'',stderr:''};
const denied = {...ok,status:1,stderr:'guest.atto:8:2: error: E_OWNERSHIP: early dispatch\n'};
test('synthetic Java adapter calls check before guest and stops on semantic failure', () => {
  let calls = 0;
  const value = observe(request,args => {
    assert.equal(args[0],'--strict-atto-standalone');
    assert.equal(args.includes('--check'),++calls === 1);
    return {...ok,status:calls === 1 ? 0 : 42};
  });
  assert.equal(value.value,42);
  assert.equal(calls,2);
  const reject = observe(request,() => {calls++; return denied});
  assert.equal(calls,3);
  assert.equal(reject.diagnostic,'E_OWNERSHIP');
});
test('wrong phase, extra output, changed input, failed process and artifact fail closed', () => {
  for (const fault of [{status:2},{signal:'SIGTERM'},{error:Error()},{stdout:'42'},
    {stderr:'guest.atto:8:2: error: syntax error near E_OWNERSHIP'},
    {stderr:denied.stderr + 'internal error'}, {stderr:'other.atto:8:2: error: E_INIT'}])
    assert.throws(() => observe(request,() => ({...denied,...fault})));
  for (const name of ['guest.atto','guest.wasm'])
    assert.throws(() => observe(request,(_,cwd) => {
      writeFileSync(join(cwd,name),'modified');
      return denied;
    }));
  assert.throws(() => observe({...request,mode:'proposal'},() => ok));
});

test('normalize only the pinned Java receiver-dispatch diagnostic', () => {
  const early = targets().find(row => row.id === 'inline_method_before_publication').request;
  const stderr = 'guest.atto:6:9: error: Atto ownership error: E_INIT: constructor cannot invoke methods on partially initialized self';
  const reject = () => ({...denied,stderr});
  assert.equal(observe(early,reject).diagnostic,'E_OWNERSHIP');
  assert.throws(() => observe(request,reject));
  for (const text of [stderr + ' extra',stderr.replace('invoke methods','read fields'),stderr.replace('E_INIT','E_PARSE')])
    assert.throws(() => observe(early,() => ({...denied,stderr:text})));
});
