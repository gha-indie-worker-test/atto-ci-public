; Abstract resource algebra for closed readonly source lowering.
; Logical call depth counts source guest functions, excluding ABI/helper frames.
; Calls are synchronous, argument evaluation finishes before callee entry.
(set-logic QF_LIA)
(declare-const arg-rank Int)
(declare-const callee-rank Int)
(declare-const actual-arg Int)
(declare-const actual-callee Int)
(define-fun max2 ((a Int) (b Int)) Int (ite (>= a b) a b))
(define-fun valid () Bool
  (and (<= 1 arg-rank) (<= 1 callee-rank)
       (<= 1 actual-arg) (<= actual-arg arg-rank)
       (<= 1 actual-callee) (<= actual-callee callee-rank)))
(define-fun reported () Int (+ 1 (max2 arg-rank callee-rank)))
; 1. The reported logical rank bounds both phases of synchronous evaluation.
(push) (assert valid)
(assert (> (+ 1 (max2 actual-arg actual-callee)) reported)) (check-sat) (pop)
; 2. Exact child peaks imply an exact combined peak, not their sum.
(push) (assert valid) (assert (= actual-arg arg-rank))
(assert (= actual-callee callee-rank))
(assert (not (= (+ 1 (max2 actual-arg actual-callee)) reported))) (check-sat) (pop)
; 3. Every direct child rank is strictly below the caller's rank.
(push) (assert valid)
(assert (or (>= arg-rank reported) (>= callee-rank reported))) (check-sat) (pop)
; 4. Ignoring an argument phase can underestimate the bound.
(push) (assert valid) (assert (> (+ 1 actual-arg) (+ 1 callee-rank))) (check-sat) (pop)
; 5. Summing sequential peaks can overestimate an exact peak.
(push) (assert valid) (assert (> (+ 1 arg-rank callee-rank) reported)) (check-sat) (pop)
; Independent payload prefix bound: at most sixteen root objects, each with
; one to thirty-two initialized i64 fields. This is not machine stack size.
(declare-const objects Int)
(declare-const payload Int)
(declare-const fields Int)
(define-fun prefix () Bool
  (and (<= 0 objects) (< objects 16) (<= (* 8 objects) payload)
       (<= payload (* 256 objects)) (<= 1 fields) (<= fields 32)))
; 6. Inductive payload lower/upper bounds for the next object.
(push) (assert prefix)
(assert (not (and (<= (* 8 (+ objects 1)) (+ payload (* 8 fields)))
                 (<= (+ payload (* 8 fields)) (* 256 (+ objects 1)))))) (check-sat) (pop)
; 7. Under these bounds the total payload is at most 4096 bytes.
(push) (assert prefix) (assert (> (+ payload (* 8 fields)) 4096)) (check-sat) (pop)
; 8. A count-only receipt cannot determine exact payload.
(push) (assert prefix) (assert (not (= (* 8 fields) 8))) (check-sat) (pop)
