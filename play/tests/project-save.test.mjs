import test from 'node:test';
import assert from 'node:assert/strict';
import {saveProjectAtomically} from '../create/project-save.js';
function fixture(initial = null) {
  let stored = initial, tail = Promise.resolve(), writes = 0;
  const storage = {getItem: () => stored, setItem: (_, value) => {stored = value; writes++;}};
  const locks = {request(key, options, callback) {
    assert.equal(key, 'project'); assert.equal(options.mode, 'exclusive');
    const next = tail.then(callback); tail = next.catch(() => {}); return next;
  }};
  return {storage, locks, writes: () => writes};
}
test('competing tabs cannot both save from the same revision', async () => {
  for (const initial of [null, 'old']) {
    const f = fixture(initial);
    const out = await Promise.allSettled(['A','B','C'].map(data => saveProjectAtomically(f.storage, f.locks, 'project', initial, data)));
    assert.equal(out.filter(x => x.status === 'fulfilled').length, 1);
    assert.equal(f.writes(), 1); assert.equal(f.storage.getItem(), 'A');
    assert.equal(await saveProjectAtomically(f.storage, f.locks, 'project', 'A', 'D'), 'D');
    assert.equal(f.storage.getItem(), 'D');
  }
});
test('missing lock manager and storage failure preserve the old data', async () => {
  const f = fixture('old');
  await assert.rejects(saveProjectAtomically(f.storage, null, 'project', 'old', 'new'), /unavailable/);
  const original = f.storage.setItem; f.storage.setItem = () => {throw new Error('quota');};
  await assert.rejects(saveProjectAtomically(f.storage, f.locks, 'project', 'old', 'new'), /quota/);
  assert.equal(f.storage.getItem(), 'old'); assert.equal(f.writes(), 0);
  f.storage.setItem = original;
  assert.equal(await saveProjectAtomically(f.storage, f.locks, 'project', 'old', 'retry'), 'retry');
});
