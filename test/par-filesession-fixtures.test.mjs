import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const contract = JSON.parse(readFileSync(new URL('../contracts/par-filesession-v1.json', import.meta.url), 'utf8'));
const load = id => readFileSync(new URL('../fixtures/actor-protocol-typestate-v1/' + id + '.atto', import.meta.url), 'utf8');
const expected = [
  ['file-session-static-valid', 'PASS'],
  ['file-session-read-before-open', 'E_PROTOCOL_ILLEGAL_MESSAGE_STATE'],
  ['file-session-read-after-close', 'E_PROTOCOL_ILLEGAL_MESSAGE_STATE'],
  ['file-session-header-mismatch', 'E_PROTOCOL_HEADER_MISMATCH'],
  ['file-session-terminal-outgoing', 'E_PROTOCOL_STATE'],
  ['file-session-foreign-target', 'E_PROTOCOL_STATE'],
  ['file-session-consumed-handle', 'E_PROTOCOL_AFFINE_HANDLE'],
  ['file-session-legacy-equivalent', 'PASS'],
];

test('manifest has exact case inventory and fail-closed evidence policy', () => {
  assert.equal(contract.schema, 'attolang.par-filesession-source.v1');
  assert.match(contract.status, /NOT_GUEST_EXECUTION/);
  assert.deepEqual(contract.cases.map(c => [c.id, c.expected_static]), expected);
  assert.deepEqual(Object.keys(contract.backend_status).sort(),
    ['cranelift','forge','hdl','java','js','llvm','net','rs','wasm']);
  assert.ok(Object.values(contract.backend_status).every(x => x === 'NOT_VERIFIED'));
  assert.equal(contract.evidence_policy.host_fixture_only_is_backend_evidence, false);
  assert.equal(contract.evidence_policy.zero_step_actions_runs_pass, false);
  assert.equal(contract.evidence_policy.exact_head_required, true);
  assert.equal(contract.evidence_policy.real_guest_required_for_runtime_certification, true);
  for (const c of contract.cases) {
    assert.equal(c.file, c.id + '.atto');
    assert.equal(c.expected_guest, c.expected_static === 'PASS' ? 'E_PROTOCOL_RUNTIME_UNSUPPORTED' : 'NO_ARTIFACT');
  }
});

test('positive source has ordered open, two reads, close and completion', () => {
  const source = load('file-session-static-valid');
  let prior = -1;
  for (const marker of ['await spawn FileServer()', 'unopened.call(OpenFile())',
    'await opening?', 'opened.call(ReadFile())', 'await reading?',
    'after_read.call(ReadFile())', 'await reading_again?', 'after_second_read.call(CloseFile())',
    'await closing?', 'closed.complete_protocol()']) {
    const index = source.indexOf(marker);
    assert.ok(index > prior, marker);
    prior = index;
  }
  assert.match(source, /state Closed as\s+terminal\s+end/);
});

const mutations = [
  ['file-session-read-before-open','unopened.call(OpenFile())','unopened.call(ReadFile())'],
  ['file-session-read-after-close','closed.complete_protocol();','val late_read = closed.call(ReadFile());'],
  ['file-session-header-mismatch','sends OpenFile, ReadFile, CloseFile','sends OpenFile, CloseFile'],
  ['file-session-terminal-outgoing','        terminal\n','        terminal\n        on ReadFile -> Opened replies ReadResult\n'],
  ['file-session-foreign-target','on OpenFile -> Opened','on OpenFile -> ForeignState'],
  ['file-session-consumed-handle','after_read.call(ReadFile())','opened.call(ReadFile())'],
];
for (const [id, from, to] of mutations) {
  test('negative is one deliberate source mutation: ' + id, () => {
    const good = load('file-session-static-valid');
    assert.equal(good.split(from).length, 2);
    assert.notEqual(from, to);
    assert.equal(load(id), good.replace(from, to));
  });
}
test('legacy spelling differs only in declaration syntax', () => {
  const good = load('file-session-static-valid');
  const legacy = good
    .replace('    sends OpenFile, ReadFile, CloseFile\n    receives OpenResult, ReadResult, CloseResult\n','')
    .replace('    state Closed as\n        terminal\n    end','    terminal state Closed');
  assert.equal(load('file-session-legacy-equivalent'), legacy);
});

test('all source fixtures reserve define for file declarations', () => {
  for (const c of contract.cases) assert.doesNotMatch(load(c.id), /^\s*define state\b/m);
});
