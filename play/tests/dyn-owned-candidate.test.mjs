// Owned Dyn<T> in the pinned browser compiler: one implementing class.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkInvalidLines, checkRuns } from './promoted-preview-checks.mjs';

test('owned Dyn example runs, moves its owner and refuses every documented misuse', async () => {
  const source = await checkRuns('dyn-interfaces');
  assert.match(source, /define pub interface Printable as/);
  assert.match(source, /define class Greeting implements Printable as/);
  assert.match(source, /val Greeting concrete = new Greeting\(\);/);
  assert.match(source, /val Dyn<Printable> erased = \(take! concrete\) as Dyn<Printable>;/);
  assert.match(source, /via_constructor = Dyn<Printable>\(take! other_concrete\)/);
  assert.match(source, /via_context = take! third_concrete/);
  assert.match(source, /return item\.describe\(\);/);
  assert.match(source, /stdio\.println\(display\(erased\)\);/);
  assert.doesNotMatch(source, /display\(erased\)\.length/);
  for (const negative of [
    'INVALID: concrete.describe()',
    'INVALID: val Dyn<Printable> forged',
    'INVALID: val Dyn<Printable> borrowed',
    'INVALID: erased.secret_field',
    'INVALID: send_to_other_tenant(erased)'
  ]) assert.ok(source.includes(negative), negative);
  checkInvalidLines('dyn-interfaces', source, 5);
});
