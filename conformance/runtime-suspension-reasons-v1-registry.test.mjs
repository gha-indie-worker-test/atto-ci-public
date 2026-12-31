import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const registry = JSON.parse(readFileSync(new URL('./runtime-suspension-reasons-v1.json', import.meta.url), 'utf8'));
const doc = readFileSync(new URL('../language/runtime-suspension-reasons-v1.md', import.meta.url), 'utf8');
assert.equal(registry.schema, 'atto.runtime.suspension-reason.v1');
assert.equal(registry.wire_abi, false);
assert.equal(registry.unknown_future_id, 'preserve_raw');
const expected = ["NONE","FUTURE_WAIT","CHANNEL_WAIT","IO_WAIT","TIMER_WAIT","ACTOR_WAIT","LOCK_WAIT","RESOURCE_WAIT","BACKPRESSURE","COOPERATIVE_YIELD","DEBUGGER_PAUSE","TASK_JOIN","SELECT_WAIT","UNKNOWN_WAIT"];
assert.deepEqual(registry.reasons.map(r=>r.id), expected.map((_,i)=>i));
assert.deepEqual(registry.reasons.map(r=>r.name), expected);
assert.equal(new Set(registry.reasons.map(r=>r.name)).size, expected.length);
for (const r of registry.reasons) {
  assert.equal(r.kind, r.id===0?'none':r.id===9?'yield':r.id===10?'debug_pause':'wait');
  if (r.id !== 0) assert.ok(doc.includes('| '+r.id+' '+r.name+' |'), 'document drift '+r.name);
}
console.log('Validated '+expected.length+' candidate identifiers and document mapping');
