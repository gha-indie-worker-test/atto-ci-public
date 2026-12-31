import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function loadWorkflow(name) {
  return readFileSync(new URL('../workflows/' + name, import.meta.url), 'utf8');
}
function triggers(yaml) {
  const found = yaml.match(/^on:\s*\n([\s\S]*?)^permissions:/m);
  assert.ok(found, 'expected top-level workflow triggers');
  return found[1];
}
for (const [name, job] of [
  ['pr-build-test-security.yml', 'build-test-security'],
  ['playground-smoke.yml', 'browser-and-guest'],
]) {
  test(name + ' reports required check on every pull request', () => {
    const contents = loadWorkflow(name);
    const on = triggers(contents);
    assert.match(on, /^  pull_request:\s*$/m);
    assert.match(on, /^  push:\s*$/m);
    assert.match(on, /^    branches: \[main\]\s*$/m);
    assert.doesNotMatch(on, /^\s+paths(?:-ignore)?:/m);
    assert.match(contents, new RegExp('^  ' + job + ':', 'm'));
  });
}

