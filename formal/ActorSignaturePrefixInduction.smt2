; Prefix invariant for an abstract ordered scalar signature comparison.
; Arrays encode arbitrary finite vectors via length n; integer tokens stand for
; complete normalized parameter tuples. This is not a Java refinement theorem.
(set-logic AUFLIA)
(declare-const n Int)
(declare-const m Int)
(declare-const i Int)
(declare-const witness Int)
(declare-const required (Array Int Int))
(declare-const offered (Array Int Int))
(declare-const requiredReturn Int)
(declare-const offeredReturn Int)
(define-fun equalAt ((k Int)) Bool (= (select required k) (select offered k)))
(define-fun prefix ((p Int)) Bool (forall ((k Int)) (=> (and (<= 0 k) (< k p)) (equalAt k))))
(define-fun guard () Bool (and (<= 0 n) (= n m) (= requiredReturn offeredReturn)))
; Base: before any comparison the empty prefix is equal.
(push) (assert guard) (assert (not (prefix 0))) (check-sat) (pop)
; Step: accepted next item preserves the prefix invariant.
(push) (assert guard) (assert (<= 0 i)) (assert (< i n)) (assert (prefix i)) (assert (equalAt i)) (assert (not (prefix (+ i 1)))) (check-sat) (pop)
; Exit: completed loop cannot hide any in-range mismatch.
(push) (assert guard) (assert (= i n)) (assert (prefix i)) (assert (<= 0 witness)) (assert (< witness n)) (assert (not (equalAt witness))) (check-sat) (pop)
; Completeness: fully equal vectors cannot fail at an in-range comparison.
(push) (assert guard) (assert (prefix n)) (assert (<= 0 i)) (assert (< i n)) (assert (not (equalAt i))) (check-sat) (pop)
; Termination measure: each permitted step decreases nonnegative n-i.
(push) (assert guard) (assert (<= 0 i)) (assert (< i n)) (assert (or (< (- n (+ i 1)) 0) (not (< (- n (+ i 1)) (- n i))))) (check-sat) (pop)
; Nonvacuous zero-length acceptance.
(push) (assert guard) (assert (= n 0)) (assert (prefix n)) (check-sat) (pop)
; Positive nonempty acceptance.
(push) (assert guard) (assert (= n 3)) (assert (prefix n)) (check-sat) (pop)
; Mutant skips current comparison: admits mismatch at position i.
(push) (assert guard) (assert (= n 2)) (assert (= i 1)) (assert (prefix i)) (assert (not (equalAt i))) (check-sat) (pop)
; Mutant drops length equality: same prefix, different vector lengths.
(push) (assert (= n 1)) (assert (= m 2)) (assert (= requiredReturn offeredReturn)) (assert (prefix n)) (check-sat) (pop)
; Mutant drops exact return equality: matching parameters, mismatched return.
(push) (assert (= n 1)) (assert (= n m)) (assert (prefix n)) (assert (distinct requiredReturn offeredReturn)) (check-sat) (pop)
