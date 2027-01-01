import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const entries = JSON.parse(await read('pattern-catalog.json')).groups.flatMap(group => group.patterns);

test('every pattern shows its work', () => {
  for (const entry of entries) {
    assert.ok(entry.stdout.trim().split('\n').length >= 2, entry.id + ' must print at least two lines');
    assert.notEqual(entry.exercise.expected, entry.expected, entry.id + ' exercise must change the result');
    assert.equal(typeof entry.exercise.stdout, 'string', entry.id + ' must record the edited output');
  }
});

test('patterns use current syntax', async () => {
  for (const entry of entries) {
    const source = await read('examples/patterns/' + entry.id + '.atto');
    const code = source.replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /[=!]==?/, entry.id + ' must compare values with eq and neq');
  }
});
