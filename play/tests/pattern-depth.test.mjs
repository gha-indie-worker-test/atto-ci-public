import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const entries = JSON.parse(await read('pattern-catalog.json')).groups.flatMap(group => group.patterns);

// Patterns that still need a realistic problem and visible output. Remove an id
// when you rewrite its example. Never add one.
const TO_REWRITE = new Set(['array-of-structs', 'struct-of-arrays', 'array-of-struct-of-arrays']);

test('every rewritten pattern shows its work', () => {
  for (const id of TO_REWRITE) assert.ok(entries.some(entry => entry.id === id), id + ' is not a pattern');
  for (const entry of entries.filter(item => !TO_REWRITE.has(item.id))) {
    assert.ok(entry.stdout.trim().split('\n').length >= 2, entry.id + ' must print at least two lines');
    assert.notEqual(entry.exercise.expected, entry.expected, entry.id + ' exercise must change the result');
    assert.equal(typeof entry.exercise.stdout, 'string', entry.id + ' must record the edited output');
  }
});

test('rewritten patterns use current syntax', async () => {
  for (const entry of entries.filter(item => !TO_REWRITE.has(item.id))) {
    const source = await read('examples/patterns/' + entry.id + '.atto');
    const code = source.replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /[=!]==?/, entry.id + ' must compare values with eq and neq');
  }
});
