import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const contract = JSON.parse(readFileSync(
  new URL('../contracts/pipe-stop-bang-alias-v1.json', import.meta.url), 'utf8'));
const doc = readFileSync(
  new URL('../language/bang-pipeline-and-stop-aliases-v1.md', import.meta.url), 'utf8');

test('the pipe bang spellings are exact semantic aliases, not separate effects', () => {
  assert.equal(contract.schema_version, 1);
  assert.equal(contract.status, 'TARGET_SOURCE_ONLY_NOT_EXECUTED');
  assert.deepEqual(contract.aliases.map(a => [a.bare, a.bang, a.direction]), [
    ['pipe', 'pipe!', 'LEFT_TO_RIGHT'],
    ['rpipe', 'rpipe!', 'RIGHT_TO_LEFT']
  ]);
  for (const v of Object.values(contract.invariants)) assert.equal(v, true);
  assert.match(doc, /not an executable-backend parity claim/);
});

test('positive cases preserve original operands and keyword direction', () => {
  assert.equal(contract.positive_fixtures.length, 8);
  const indexed = new Map(contract.aliases.map(a => [a.bang, a.bare]));
  const pipes = contract.positive_fixtures.filter(x => x.context === 'directed_pipeline');
  assert.equal(pipes.length, 4);
  for (const fixture of pipes) {
    assert.match(fixture.input, /(?:pipe!|rpipe!)/);
    const normalized = fixture.input.replace(/\b(?:rpipe!|pipe!)(?![\w])/g,
      found => indexed.get(found));
    assert.equal(normalized, fixture.equivalent, fixture.id);
  }
});

test('stop! is the only stop operation and bare stop is a name', () => {
  assert.deepEqual(contract.reserved_operation, {
    spelling: 'stop!', role: 'recognized_graceful_stop', bare_spelling_is_ordinary_identifier: true
  });
  const names = contract.positive_fixtures.filter(x => x.context === 'ordinary_identifier');
  assert.deepEqual(names.map(x => x.id), ['stop_value_name', 'stop_parameter_name']);
  for (const fixture of names) assert.match(fixture.input, /\bstop\b(?!!)/);
  assert.match(doc, /stop_op         = "stop!" ;/);
});

test('negative cases protect lexing, method names and security boundaries', () => {
  const ids = contract.negative_fixtures.map(x => x.id);
  assert.deepEqual(ids, [
    'mixed_directions', 'split_bang', 'split_stop', 'prefix_identifier',
    'suffix_identifier', 'fabricated_factory', 'unrelated_method', 'comment',
    'string', 'quoted_symbol', 'stop_member_missing_space',
    'bare_stop_statement'
  ]);
  for (const fixture of contract.negative_fixtures)
    assert.ok(fixture.input && fixture.reason, fixture.id);
  assert.match(doc, /TenantVM capabilities/);
  assert.match(doc, /force termination/);
  assert.match(doc, /same effect\/return type/);
});
