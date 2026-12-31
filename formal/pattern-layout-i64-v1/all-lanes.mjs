import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

// Proof by Euclidean decomposition and lexicographic order of (block, field, lane).
// A byte offset is 8*slot. No pointer, allocator, or compiler refinement claim.
const widths = Array.from({length: 11}, (_, i) => 2 ** i);
const results = [];
for (const w of widths) {
  const common = `(set-option :timeout 5000)
(set-logic QF_AUFLIA)
(declare-const b Int)
(declare-const c Int)
(declare-const f Int)
(declare-const g Int)
(declare-const r Int)
(declare-const s Int)
(declare-const q Int)
(declare-const t Int)
(declare-const mem (Array Int Int))
(declare-const v Int)
(define-fun W () Int ${w})
(define-fun S () Int ${3*w})
(define-fun row ((x Int) (y Int)) Int (+ (* W x) y))
(define-fun slot ((x Int) (y Int) (z Int)) Int (+ (* S x) (* W y) z))
(define-fun lane ((x Int)) Bool (and (<= 0 x) (< x W)))
(define-fun field ((x Int)) Bool (and (<= 0 x) (< x 3)))
(define-fun a () Int (slot b f r))
(define-fun d () Int (slot c g s))
(define-fun n () Int (row q t))
(define-fun blocks () Int (+ q (ite (= t 0) 0 1)))
(define-fun cap () Int (* S blocks))
(assert (and (lane r) (lane s) (lane t) (field f) (field g)))
`;
  // Block, field and lane order partition any two distinct tuples. Each
  // strict comparison implies at least one whole slot of separation.
  const cases = [
    ['block_order', 'unsat', '(and (< b c) (>= a d))'],
    ['field_order', 'unsat', '(and (= b c) (< f g) (>= a d))'],
    ['lane_order', 'unsat', '(and (= b c) (= f g) (< r s) (>= a d))'],
    ['byte_bounds', 'unsat', '(and (>= q 0) (>= b 0) (< b blocks) (or (< (* 8 a) 0) (> (+ (* 8 a) 8) (* 8 cap))))'],
    ['logical_row_block_bound', 'unsat', '(and (>= q 0) (>= b 0) (< (row b r) n) (>= b blocks))'],
    ['padding_row_distinct', 'unsat', '(and (< (row b r) n) (<= n (row c s)) (= b c) (= r s))'],
    ['store_preserves_other', 'unsat', '(and (distinct a d) (distinct (select (store mem a v) d) (select mem d)))'],
    ['roundup_fits_i64', 'unsat', '(and (>= q 0) (<= (* 8 cap) 9223372036854775807) (> (+ n (- W 1)) 9223372036854775807))'],
    ['mutant_wrong_stride', 'sat', '(and (= b 1) (= c 0) (= f 0) (= g 1) (= r 0) (= s 0) (= (+ (* W b) (* W f) r) (+ (* W c) (* W g) s)))'],
  ];
  // Distinct tuple -> distinct slot follows by total order and the first
  // three lemmas, swapping tuples when necessary. Hence inverse row and
  // field are unique for any valid encoded slot (Euclidean division yields
  // its unique block/field/lane tuple). Padding rows differ by lemma six.
  const model = common + cases.map(([label, , expr]) => `(echo "${label}")\n(push)(assert ${expr})(check-sat)(pop)\n`).join('');
  const p = spawnSync('z3', ['-in', '-smt2'], {input: model, encoding:'utf8', timeout:60000, maxBuffer:1024*1024});
  assert.equal(p.error, undefined, `lane width ${w}: ${p.error}`);
  assert.equal(p.signal, null);
  assert.equal(p.status, 0, p.stderr);
  assert.equal(p.stderr, '');
  assert.deepEqual(p.stdout.trim().split(/\r?\n/), cases.flatMap(([label, verdict]) => [label, verdict]), `lane width ${w}`);
  results.push({width:w, sha256:createHash('sha256').update(model).digest('hex'), unsat:8, sat:1});
}
console.log(JSON.stringify({scope:'homogeneous model only; no guest or compiler refinement',results}, null, 2));
