import test from "node:test";
import assert from "node:assert/strict";
import {explore, mutations} from "../verification/formal/scheduler-budget-lifecycle-v1.mjs";
test("all reachable bounded states preserve execution and cleanup accounting",()=>{
  const result=explore();
  assert.equal(result.violation,null);
  assert.ok(result.states>100 && result.transitions>result.states && result.denied>0);
  assert.ok(result.terminal>0 && result.restarted>0);
  console.log(JSON.stringify(result));
});
for(const mutation of mutations)test("negative control: "+mutation,()=>{
  const result=explore(mutation);
  assert.ok(result.violation, "mutation survived");
  assert.ok(result.trace.length>0);
  console.log(JSON.stringify({mutation,...result}));
});
