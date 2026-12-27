import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const bytes = readFileSync(new URL('./retirement-product.smt2', import.meta.url));
const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
assert.equal(blob, '735e3c1685c89d75cfa62bdd73403e479b698a55');
const model = bytes.toString('utf8');
const expected = [...Array(8).fill('unsat'), ...Array(4).fill('sat')];
const mutations = [
  ['lose_cancel_debt', '(+ c (ite cancel 1 0) (- (ite settle-c 1 0)))', '(+ c (- (ite settle-c 1 0)))', 3],
  ['ignore_pooled_debt', '(and (= op 8) s (not q) (= p 0) (= l 0) (= c 0))', '(and (= op 8) s (not q) (= l 0) (= c 0))', 1],
  ['ignore_physical_debt', '(and (= op 8) s (not q) (= p 0) (= l 0) (= c 0))', '(and (= op 8) s (not q) (= p 0))', 1],
  ['ignore_quarantine', '(and (= op 8) s (not q) (= p 0) (= l 0) (= c 0))', '(and (= op 8) s (= p 0) (= l 0) (= c 0))', 1],
  ['admit_after_seal', '(and (= op 1) (not s) (not q) (not r) (< p cap))', '(and (= op 1) (not q) (not r) (< p cap))', 2],
  ['clear_quarantine', '(or q quarantine)', 'quarantine', 6],
  ['physical_discharges_pool', '(+ p (ite admit-p 1 0) (- (ite settle-p 1 0)))', '(+ p (ite admit-p 1 0) (- (ite settle-p 1 0)) (- (ite settle-l 1 0)))', 5],
];
const dir = mkdtempSync(join(tmpdir(), 'atto-retirement-proof-'));
try {
  function solve(source) {
    const file = join(dir, 'model.smt2');
    writeFileSync(file, source);
    const r = spawnSync(process.env.Z3 || 'z3', [file], { encoding: 'utf8', timeout: 15000, maxBuffer: 65536 });
    assert.ifError(r.error);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr.trim(), '');
    const actual = r.stdout.trim().split(/\r?\n/);
    assert.equal(actual.length, expected.length);
    assert.ok(actual.every(x => x === 'sat' || x === 'unsat'));
    return actual;
  }
  assert.deepEqual(solve(model), expected);
  for (const [name, old, replacement, index] of mutations) {
    assert.equal(model.split(old).length, 2, name);
    const actual = solve(model.replace(old, replacement));
    assert.equal(expected[index], 'unsat', name);
    assert.equal(actual[index], 'sat', name);
    console.log(`MUTATION_DETECTED ${name} query=${index + 1}`);
  }
  console.log(`RETIREMENT_PRODUCT_PROOF_PASS baseline=12 mutants=${mutations.length} queries=${12 * (1 + mutations.length)}`);
} finally { rmSync(dir, { recursive: true, force: true }); }
