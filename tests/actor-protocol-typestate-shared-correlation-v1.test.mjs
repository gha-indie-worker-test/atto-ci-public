import test from "node:test";
import assert from "node:assert/strict";
import {explore} from "../scripts/par-shared-mailbox-correlation-v1.mjs";
test("finite two-session receipt and cancellation interleavings",()=>{
  const results=[1,2].map(c=>explore(c));
  assert.deepEqual(results.map(x=>[x.states,x.edges]),[[8268,286240],[8660,299960]]);
  for(const x of results){assert.equal(x.error,null);assert.ok(x.accepted&&x.ignored&&x.cancels&&x.restarts);}
  const controls=["restore_after_commit","ignore_epoch","ignore_owner"].map(m=>explore(1,m));
  for(const x of controls)assert.ok(x.error&&x.trace.length,x.mutant);
  console.log(JSON.stringify({results,controls}));
});
