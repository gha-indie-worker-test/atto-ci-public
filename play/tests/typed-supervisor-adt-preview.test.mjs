import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const id = 'preview/typed-supervisor-notices';

test('supervisor ADT preview remains visible and diagnostic-only', async () => {
  const [html, app, profile, source] = await Promise.all([
    read('index.html'), read('src/app.js'),
    read('example-backend-profile.json').then(JSON.parse),
    read('examples/' + id + '.atto')
  ]);
  assert.equal(html.split('value="' + id + '"').length - 1, 1);
  assert.ok(html.includes('Supervisor / actor protocols: enums, ADTs and CONTROL'));
  const available = JSON.parse(app.match(/const PREVIEW_EXAMPLES = new Set\((\[[^\n]+\])\)/)[1]);
  const executable = JSON.parse(app.match(/const EXECUTABLE_PREVIEWS = new Set\((\[[^\n]+\])\)/)[1]);
  assert.equal(available.filter(x => x === id).length, 1);
  assert.ok(!executable.includes(id));
  assert.deepEqual(profile.preview.filter(x => x.name === 'typed-supervisor-notices'),
    [{name: 'typed-supervisor-notices', expect: 'preview-only'}]);
  assert.match(source, /^\/\/ SYNTAX PREVIEW — NOT browser-lowered/);
  assert.match(source, /define enum WorkerMsg\s*\{/);
  assert.match(source, /define enum WorkerEvent\s*\{/);
  assert.match(source, /receives WorkerMsg\s+sends WorkerEvent/);
  assert.match(source, /receives WorkerEvent\s+sends never/);
  for (const variant of ['Run', 'CheckStatus', 'Completed', 'Ready']) {
    assert.match(source, new RegExp('on ' + variant + '\\b'));
  }
  assert.match(source, /reply_to\.send\(WorkerEvent\.Completed/);
  assert.match(source, /reply_to\.send\(WorkerEvent\.Ready\)/);
  assert.match(source, /child\.send\(WorkerMsg\.Run/);
  assert.match(source, /panic new Error/);
  assert.match(source, /on_child_failure\(ChildFailureNotice notice\)/);
  assert.match(source, /never application-constructible/);
  assert.doesNotMatch(source, /^(?!\s*\/\/).*new ChildFailureNotice/m);
  assert.match(source, /child\.send\(WorkerEvent\.Ready\) \(wrong nominal enum family\)/);
  assert.match(source, /local capability, not raw serializable bytes/);
  assert.match(source, /Wire bytes alone never authenticate CONTROL/);
});
