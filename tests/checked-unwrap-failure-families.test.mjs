// Bounded abstract contract, not compiler/guest/runtime evidence.
// Scope: ordinary unwrap vs terminal expect, operand/cleanup cardinality,
// catch/trap distinction, symbolic payload identity and actor notice cardinality.
// Actor 'throw' denotes the unhandled family at entry to existing escalation,
// not a replacement for the actor recovery/escalation state machine.
// Cleanup panic uses an abstract primary-family override; this does not model
// the supplemental cleanup error payload, host fatal or cancellation paths.
import test from 'node:test';
import assert from 'node:assert/strict';

function evaluate(input, mutation = "") {
  const {operation, tag, boundary, evaluated, payload, cleanup} = input;
  if (!evaluated) return {kind:"skipped",value:null,reads:0,cleanups:0,notices:0};
  let kind = "value", value = payload;
  if (tag === "failure") {
    kind = operation === "expect" || mutation === "unwrap_panics" ? "panic" : "throw";
    value = mutation === "lose_payload" && operation === "unwrap" ? null : payload;
  }
  if (cleanup === "panic") kind = "panic";
  if ((kind === "throw" || (mutation === "trap_panic" && kind === "panic")) && boundary === "trap") kind = "err";
  else if (kind === "throw" && boundary === "catch") kind = "caught";
  return {kind,value,reads:mutation==="repeat_operand"?2:1,cleanups:mutation==="skip_cleanup"?0:1,notices:boundary==="actor" && (kind==="throw"||kind==="panic")?1:0};
}

function verify(mutation = "") {
  let cases=0, failures=0, first=null;
  // Independent finite outcome table: [none, catch, trap, actor].
  const boundaries=["none","catch","trap","actor"];
  const expected={success:["value","value","value","value"],unwrap:["throw","caught","err","throw"],expect:["panic","panic","panic","panic"],cleanup:["panic","panic","panic","panic"]};
  for(const family of ["Option","Result"])
  for(const operation of ["unwrap","expect"])
  for(const tag of ["success","failure"])
  for(const boundary of boundaries)
  for(const evaluated of [false,true])
  for(const cleanup of ["normal","panic"]) {
    // Token identity is a stand-in for reference identity, not a runtime representation.
    const payload=Object.freeze({family,tag});
    const input={family,operation,tag,boundary,evaluated,payload,cleanup};
    const got=evaluate(input,mutation);
    const row=cleanup==="panic"?"cleanup":tag==="success"?"success":operation;
    const kind=evaluated?expected[row][boundaries.indexOf(boundary)]:"skipped";
    const notices=evaluated&&boundary==="actor"&&(kind==="panic"||kind==="throw")?1:0;
    const ok=got.kind===kind && got.reads===Number(evaluated) &&
      got.cleanups===Number(evaluated) && got.notices===notices &&
      got.value===(evaluated?payload:null);
    cases++;
    if(!ok){failures++;first??={family,operation,tag,boundary,evaluated,cleanup,expected:kind,actual:got.kind};}
  }
  return {cases,failures,first};
}

test('checked unwrap finite failure-family model (HOST_ONLY)',()=> {
  assert.deepEqual(verify(),{cases:128,failures:0,first:null});
});
for (const mutation of ["unwrap_panics","trap_panic","lose_payload","repeat_operand","skip_cleanup"]) {
  test('reject weakened contract: '+mutation,()=> {
    assert.ok(verify(mutation).failures>0);
  });
}
