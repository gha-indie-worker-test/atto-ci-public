// Every actor, serial included, reaches its fields through handle_state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

/** Direct `self.field` uses of the fields that an actor declares. */
function directAccess(source) {
  const found = [];
  let fields = null, close = null;
  for (const [index, raw] of source.split('\n').entries()) {
    const line = raw.replace(/\/\/.*/, '');
    const header = line.match(/^(\s*)(?:pub\s+)?define\b.*\bactor\b/);
    if (header) {
      fields = new Set();
      close = new RegExp('^' + header[1] + '(?:end\\b|\\})');
    } else if (fields && close.test(line)) {
      fields = null;
    } else if (fields) {
      const field = line.match(/^\s*(?:let|val|var)\s+(?:[\w<>,]+\s+)?(\w+)\s*(?::[^=]+)?=/);
      if (field) fields.add(field[1]);
      for (const use of line.matchAll(/\bself\.(\w+)\b(?!\s*\()/g))
        if (fields.has(use[1])) found.push(index + 1);
    }
  }
  return found;
}

test('the check finds direct reads and writes', () => {
  const actor = body => 'define serial actor A as\n  let int n = 0;\n' + body + '\nend\n';
  assert.deepEqual(directAccess(actor('  self.n = 1;')), [3]);
  assert.deepEqual(directAccess(actor('  stdio.println(self.n);')), [3]);
  assert.deepEqual(directAccess(actor('  self.handle_state(critical-write |s| -> { s.n = 1; }); // self.n')), []);
});

test('no example or task fixture touches actor fields directly', async () => {
  let actors = 0;
  for (const dir of ['../examples/', '../fixtures/task-guests/']) {
    const root = new URL(dir, import.meta.url);
    for (const name of await readdir(root, { recursive: true })) {
      if (!name.endsWith('.atto')) continue;
      const source = await readFile(new URL(name, root), 'utf8');
      if (/define\b.*\bactor\b/.test(source)) actors++;
      assert.deepEqual(directAccess(source), [], name + ': use self.handle_state(...)');
    }
  }
  assert.ok(actors >= 18, 'actor sources found: ' + actors);
});
