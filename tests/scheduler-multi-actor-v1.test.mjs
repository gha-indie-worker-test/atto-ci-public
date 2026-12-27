import test from 'node:test';
import assert from 'node:assert/strict';
import {explore,mutants} from '../verification/formal/scheduler-multi-actor-v1.mjs';
test('all reachable multi-actor states preserve carrier and capacity invariants',()=>{
  const result=explore();
  assert.equal(result.violation,null);
  assert.ok(result.states>100 && result.transitions>result.states && result.denied>0);
  assert.equal(result.maxActive,2);
  assert.equal(result.allTerminal,1);
  console.log(JSON.stringify(result));
});
for(const mutant of mutants)test('negative control: '+mutant,()=>{
  const result=explore(mutant);
  assert.ok(result.violation, 'mutant survived');
  assert.ok(result.trace.length>0);
  console.log(JSON.stringify({mutant,...result}));
});
