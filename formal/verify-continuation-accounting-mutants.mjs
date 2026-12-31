import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Abstract transition-model mutation replay. No production refinement claim.
const cases = [
  {
    file: 'continuation-multi-upgrade-accounting-v1.smt2',
    blob: '42b7795ab7f99ffbf333eba3115981e532c3514d',
    expected: [...Array(5).fill('unsat'), ...Array(4).fill('sat')],
    mutants: [
      ['lose_previous_draining', '(ite (= op 3) (+ draining active) (- draining (ite (= op 2) 1 0)))', '(ite (= op 3) active (- draining (ite (= op 2) 1 0)))', 1],
      ['unbounded_reserve', '(and (= op 0) (< used cap))', '(= op 0)', 3],
      ['settlement_no_debit', '(+ used (ite (= op 0) 1 (ite (or (= op 1) (= op 2)) (- 1) 0)))', '(+ used (ite (= op 0) 1 0))', 4],
    ],
  },
  {
    file: 'continuation-ticket-accounting-refinement-v1.smt2',
    blob: '3bf5335b3e8184fa8ee36ab1acc297083881992b',
    expected: [...Array(6).fill('unsat'), ...Array(4).fill('sat')],
    mutants: [
      ['reissue_released_ticket', '(and (= op 0) (not issued) (< used cap))', '(and (= op 0) (not held) (< used cap))', 4],
      ['repeat_settlement', '(and (= op 1) held)', '(= op 1)', 4],
      ['rewrite_ticket_generation', '(define-fun gen_n () Int (ite (= op 0) epoch gen))', '(define-fun gen_n () Int (ite (or (= op 0) (= op 5)) epoch_n gen))', 3],
    ],
  },
];
const dir = mkdtempSync(join(tmpdir(), 'atto-continuation-proof-'));
let queries = 0, mutations = 0;
try {
  for (const test of cases) {
    const bytes = readFileSync(new URL(test.file, import.meta.url));
    const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    assert.equal(blob, test.blob, test.file);
    const model = bytes.toString('utf8');
    function solve(source) {
      const file = join(dir, 'model.smt2');
      writeFileSync(file, source);
      const r = spawnSync(process.env.Z3 || 'z3', [file], { encoding: 'utf8', timeout: 30000, maxBuffer: 65536 });
      assert.ifError(r.error);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stderr.trim(), '');
      const actual = r.stdout.trim().split(/\r?\n/);
      assert.equal(actual.length, test.expected.length, test.file);
      assert.ok(actual.every(x => x === 'sat' || x === 'unsat'));
      queries += actual.length;
      return actual;
    }
    assert.deepEqual(solve(model), test.expected);
    for (const [name, old, replacement, index] of test.mutants) {
      assert.equal(model.split(old).length, 2, name);
      assert.equal(test.expected[index], 'unsat', name);
      const result = solve(model.replace(old, replacement));
      assert.equal(result[index], 'sat', name);
      mutations++;
      console.log('MUTATION_DETECTED ' + name + ' query=' + (index + 1));
    }
  }
  assert.equal(queries, 76);
  assert.equal(mutations, 6);
  console.log('CONTINUATION_ACCOUNTING_MUTANTS_PASS queries=76 mutants=6');
} finally { rmSync(dir, { recursive: true, force: true }); }
