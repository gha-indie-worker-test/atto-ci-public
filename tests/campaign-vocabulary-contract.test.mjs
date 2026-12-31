// Source-only checks for contracts/campaign-vocabulary-v1/registry.json.
// Run: node --test tests/campaign-vocabulary-contract.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const registry = JSON.parse(read('contracts/campaign-vocabulary-v1/registry.json'));
const catalog = JSON.parse(read('contracts/keyword-taxonomy-v1/catalog.json'));
const record = read('docs/audit/campaign-reconciliation-20261226.md');
const drafts = new Map(registry.drafts.map((d) => [d.pr, d]));

test('each word is listed once and names one valid owner', () => {
  const words = registry.words.map((w) => w.spelling);
  assert.equal(new Set(words).size, words.length);
  for (const w of registry.words) {
    assert.ok(w.status in registry.statuses, w.spelling);
    if (w.status === 'on_main') assert.equal(w.owner_pr, null, w.spelling);
    else assert.ok(drafts.has(w.owner_pr), w.spelling);
    if (w.status === 'candidate') assert.notEqual(drafts.get(w.owner_pr).disposition, 'fold', w.spelling);
  }
});

test('claims about main quote text that exists', () => {
  for (const w of registry.words) {
    if (w.status === 'on_main' || w.status === 'conflict') assert.ok(w.main_evidence, w.spelling);
    if (w.main_evidence) assert.ok(read(w.main_evidence.path).includes(w.main_evidence.contains), w.spelling);
  }
});

test('no new word collides with the documented reserved words', () => {
  const reserved = new Set(catalog.reserved_groups.flatMap((g) => g.words));
  for (const w of registry.words) assert.ok(!reserved.has(w.spelling.replace(/!+$/, '')), w.spelling);
});

test('dispositions are complete, acyclic and match the written record', () => {
  assert.equal(drafts.size, registry.drafts.length);
  const visit = (pr, path) => {
    assert.ok(!path.includes(pr), 'cycle ' + [...path, pr].join(' -> '));
    for (const next of drafts.get(pr).depends_on) {
      assert.ok(drafts.has(next), `${pr} -> ${next}`);
      visit(next, [...path, pr]);
    }
  };
  for (const d of registry.drafts) {
    visit(d.pr, []);
    if (d.disposition === 'fold') {
      assert.ok(d.depends_on.length > 0, String(d.pr));
      for (const target of d.depends_on) assert.notEqual(drafts.get(target).disposition, 'fold');
    }
    assert.ok(record.includes('#' + d.pr), `record omits #${d.pr}`);
  }
});
