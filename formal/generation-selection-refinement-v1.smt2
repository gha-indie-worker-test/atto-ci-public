(set-logic QF_BV)
(declare-const epoch (_ BitVec 64))
(declare-const expected_epoch (_ BitVec 64))
(declare-const lock_digest (_ BitVec 256))
(declare-const artifact (_ BitVec 256))
(declare-const expected_lock (_ BitVec 256))
(declare-const expected_artifact (_ BitVec 256))
(declare-const candidate_lock (_ BitVec 256))
(declare-const candidate_artifact (_ BitVec 256))
(define-fun zero64 () (_ BitVec 64) (_ bv0 64))
(define-fun zero256 () (_ BitVec 256) (_ bv0 256))
(define-fun valid ((e (_ BitVec 64)) (l (_ BitVec 256)) (a (_ BitVec 256))) Bool
 (ite (= e zero64) (and (= l zero256) (= a zero256)) (and (distinct l zero256) (distinct a zero256))))
(assert (valid epoch lock_digest artifact))
(assert (valid expected_epoch expected_lock expected_artifact))
(assert (distinct candidate_lock zero256))
(assert (distinct candidate_artifact zero256))
(define-fun fresh () Bool (and (= epoch expected_epoch) (= lock_digest expected_lock) (= artifact expected_artifact)))
(define-fun accepted () Bool (and fresh (distinct epoch #xffffffffffffffff)))
(define-fun next_epoch () (_ BitVec 64) (ite accepted (bvadd epoch (_ bv1 64)) epoch))
(define-fun next_lock () (_ BitVec 256) (ite accepted candidate_lock lock_digest))
(define-fun next_artifact () (_ BitVec 256) (ite accepted candidate_artifact artifact))
; Complete tuple identity comparison: same epoch alone is insufficient.
(push) (assert (and accepted (or (distinct lock_digest expected_lock) (distinct artifact expected_artifact)))) (check-sat) (pop)
; Rejection preserves all fields.
(push) (assert (and (not accepted) (or (distinct next_epoch epoch) (distinct next_lock lock_digest) (distinct next_artifact artifact)))) (check-sat) (pop)
; Valid state remains valid.
(push) (assert (not (valid next_epoch next_lock next_artifact))) (check-sat) (pop)
; Commit is strictly monotone.
(push) (assert (and accepted (bvule next_epoch epoch))) (check-sat) (pop)
; Commit agrees with widened arithmetic.
(push) (assert (and accepted (distinct ((_ zero_extend 1) next_epoch) (bvadd ((_ zero_extend 1) epoch) (_ bv1 65))))) (check-sat) (pop)
; Exact candidate pair published together.
(push) (assert (and accepted (or (distinct next_lock candidate_lock) (distinct next_artifact candidate_artifact)))) (check-sat) (pop)
; Weakened epoch-only check permits wrong digest identity.
(push) (assert (= epoch expected_epoch)) (assert (distinct epoch #xffffffffffffffff)) (assert (not fresh)) (check-sat) (pop)
; A valid initial selection can advance.
(push) (assert (= epoch zero64)) (assert accepted) (check-sat) (pop)
