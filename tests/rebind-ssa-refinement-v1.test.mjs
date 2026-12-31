// Bounded host-model differential, not a proof of production compiler lowering.
// One incoming caller-owned object (0), fresh callee-owned replacements (1..n).
// No heap reference box in the SSA representation; the ownership bit is a model
// of a path-sensitive compiler drop fact, not a prescribed runtime layout.
import assert from "node:assert/strict";
import test from "node:test";

const ops = ["read", "write", "fresh", "rhs-fail", "loan", "release", "exit", "unwind"];
function run(trace, rebind, writable, ssa, mutant = "") {
  const values = [5], drops = [0], observations = [];
  let slot = {id:0, owned:false}; // reference interpreter only
  let id = 0, owns = false;     // SSA current value and ownership fact
  let liveLoan = false, done = false, evaluated = 0, caller = 0;
  const current = () => ssa ? id : slot.id;
  const owned = () => ssa ? owns : slot.owned;
  const retire = () => { if (owned() || mutant === "drop-borrow") drops[current()]++; };
  function replace(next) {
    retire();
    if (ssa) { id = next; owns = true; }
    else slot = {id:next, owned:true};
    if (mutant === "writeback") caller = next;
  }
  for (const op of trace) {
    if (done) break;
    switch(op) {
      case "read": observations.push(["read",values[current()]]); break;
      case "write":
        if (!writable || liveLoan) observations.push(["reject",op]);
        else values[current()]++;
        break;
      case "fresh":
      case "rhs-fail":
        if (!rebind || liveLoan) { observations.push(["reject",op]); break; }
        evaluated++;
        if (op === "rhs-fail") {
          observations.push(["rhs-fail",current()]);
          if (mutant === "early-drop") retire();
          // RHS failure unwinds the still-current binding.
          retire(); done = true; break;
        }
        values.push(5); drops.push(0); replace(values.length-1); break;
      case "loan":
        if (liveLoan) observations.push(["reject",op]); else liveLoan = true;
        break;
      case "release":
        if (!liveLoan) observations.push(["reject",op]); else liveLoan = false;
        break;
      case "exit":
      case "unwind":
        if (liveLoan) { observations.push(["reject",op]); break; }
        retire(); done = true; observations.push([op]); break;
    }
  }
  return {caller, values, drops, observations, evaluated, done, liveLoan,
          current:current(), owned:owned()};
}

function* traces(prefix, remaining) {
  yield prefix;
  if (remaining) for (const op of ops) yield* traces([...prefix,op],remaining-1);
}

test("bounded SSA rebinding refines local-slot behavior and preserves caller authority",()=>{
  let count=0;
  for (const trace of traces([],5)) for (const rebind of [false,true]) for(const writable of [false,true]) {
    const reference=run(trace,rebind,writable,false);
    const lowered=run(trace,rebind,writable,true);
    assert.deepEqual(lowered,reference);
    assert.equal(lowered.caller,0);
    assert.equal(lowered.drops[0],0);
    for(let i=1;i<lowered.drops.length;i++)
      assert.equal(lowered.drops[i],lowered.done || i!==lowered.current ? 1 : 0);
    if (!rebind) { assert.equal(lowered.evaluated,0); assert.equal(lowered.values.length,1); }
    if (!writable) assert.equal(lowered.values[0],5);
    count++;
  }
  assert.equal(count,149796);
  console.log("REBind SSA model: "+count+" bounded traces (MODEL_ONLY)");
});

test("mutation controls witness caller writeback, borrowed drop, and early RHS retirement",()=>{
  for(const [trace,mutant] of [
    [["fresh","write","exit"],"writeback"],
    [["exit"],"drop-borrow"],
    [["fresh","rhs-fail"],"early-drop"]
  ]) assert.notDeepEqual(run(trace,true,true,true,mutant),run(trace,true,true,false));
  const success=run(["write","fresh","write","exit"],true,true,true);
  assert.deepEqual(success.values,[6,6]);
  assert.deepEqual(success.drops,[0,1]);
  const failure=run(["fresh","rhs-fail"],true,true,true);
  assert.equal(failure.evaluated,2);
  assert.deepEqual(failure.drops,[0,1]);
});
