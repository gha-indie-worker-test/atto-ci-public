import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, STORAGE_AUTHORITY_KEY, BACKUP_FORMAT, readPrograms, saveProgram, deleteProgram, importPrograms } from '../src/saved-programs.js';

// Enumerate ordered libraries over three names and three text classes.
// The oracle uses an ordered Map rather than the implementation's array filtering.
const names = ['A', 'B', 'C'];
const sources = ['', 'plain', '🚀\n'];
function* libraries(prefix = [], limit = names.length) {
  yield prefix;
  if (prefix.length === limit) return;
  for (const name of names) {
    if (prefix.some(p => p.name === name)) continue;
    for (const source of sources)
      yield* libraries([...prefix, { name, source, updatedAt: 1 }], limit);
  }
}
function memory(initial) {
  let raw = JSON.stringify(initial), writes = 0;
  return {
    getItem(key) { if (key === STORAGE_AUTHORITY_KEY) return null; assert.equal(key, STORAGE_KEY); return raw; },
    setItem(key, value) { assert.equal(key, STORAGE_KEY); raw = value; writes++; },
    get writes() { return writes; }
  };
}
function verify(initial, expected, invoke) {
  const storage = memory(initial);
  const before = storage.getItem(STORAGE_KEY);
  if (expected === null) {
    assert.throws(() => invoke(storage));
    assert.equal(storage.writes, 0);
    assert.equal(storage.getItem(STORAGE_KEY), before);
  } else {
    invoke(storage);
    assert.equal(storage.writes, 1);
    assert.deepEqual(readPrograms(storage), expected);
    assert.equal(new Set(expected.map(p => p.name)).size, expected.length);
  }
}
test('bounded exhaustive storage transition refinement', () => {
  let states = 0, checked = 0, accepted = 0, rejected = 0;
  const incomingLibraries = [...libraries([], 2)];
  for (const state of libraries()) {
    states++;
    const old = new Map(state.map(p => [p.name, p]));
    function check(expected, invoke) {
      verify(state, expected, invoke);
      checked++;
      if (expected === null) rejected++; else accepted++;
    }
    for (const name of names) {
      for (const source of sources) {
        const record = { name, source, updatedAt: 2 };
        const model = new Map([[name, record]]);
        for (const [k, v] of old) if (!model.has(k)) model.set(k, v);
        check([...model.values()], storage => saveProgram(storage, name, source, 2));
      }
      const model = new Map(old);
      const existed = model.delete(name);
      check(existed ? [...model.values()] : null, storage => deleteProgram(storage, name));
    }
    for (const incoming of incomingLibraries) {
      const backup = JSON.stringify({ format: BACKUP_FORMAT, programs: incoming });
      for (const policy of ['reject', 'keep', 'replace']) {
        const collision = incoming.some(p => old.has(p.name));
        let expected = null;
        if (policy !== 'reject' || !collision) {
          const model = new Map();
          for (const record of incoming)
            if (policy !== 'keep' || !old.has(record.name)) model.set(record.name, record);
          for (const [k, v] of old) if (!model.has(k)) model.set(k, v);
          expected = [...model.values()];
        }
        check(expected, storage => importPrograms(storage, backup, { onConflict: policy }));
      }
    }
  }
  assert.equal(states, 226);
  assert.equal(incomingLibraries.length, 64);
  assert.equal(checked, states * (12 + 3 * incomingLibraries.length));
  assert.equal(accepted + rejected, checked);
  console.log(JSON.stringify({states, checked, accepted, rejected}));
});
