import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compileProgramV2,compileProgramIRV2,compileToProgramIRV2} from './src/program-v2.mjs';
const dir='../platform-conformance/fixtures/implicit-receiver-v1/';
const cases=['arity','family-over-free','private-helper','index-binder-does-not-leak',
  'scoped-shadow-does-not-leak','sibling-branch-shadow','wrong-arity-no-free-fallback',
  'index-binder-shadows-in-loop','nested-branch-shadow','scoped-shadow-in-branch','shadowed-parameter'];
for(const [index,name] of cases.entries()){
  const text=fs.readFileSync(dir+name+'.atto','utf8');
  if(index<6){
    const code=compileProgramV2(text);
    assert.equal(compileProgramIRV2(JSON.parse(JSON.stringify(compileToProgramIRV2(text)))),code);
    assert.equal((await import('data:text/javascript,'+encodeURIComponent(code))).main(),42n);
  }else{
    assert.throws(()=>compileProgramV2(text),index===6?/method arity mismatch for ValueCell.read/:/shadowed method target: read/);
  }
  console.log('PASS '+name);
}
