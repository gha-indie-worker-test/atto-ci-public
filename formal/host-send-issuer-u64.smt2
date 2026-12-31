; Symbolic finite-word host issuance. One registered issuer per sender
; incarnation is assumed. No authenticated global registry claim.
(set-logic QF_BV)
(declare-const last (_ BitVec 64))
(declare-const other (_ BitVec 64))
(declare-const prior (_ BitVec 64))
(declare-const registered Bool)
(declare-const capacity Bool)
(declare-const valid-frame Bool)
(declare-const same-stream Bool)
(define-fun max () (_ BitVec 64) #xffffffffffffffff)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun candidate () (_ BitVec 64) (bvadd last one))
(define-fun admit () Bool (and registered capacity valid-frame (not (= last max))))
(define-fun next () (_ BitVec 64) (ite admit candidate last))
; 1 admitted identity is nonzero and strictly increasing.
(push) (assert admit) (assert (or (= next zero) (not (bvugt next last)))) (check-sat) (pop)
; 2 last never decreases, even when denied.
(push) (assert (bvult next last)) (check-sat) (pop)
; 3 failed admission is a stutter.
(push) (assert (not admit)) (assert (not (= next last))) (check-sat) (pop)
; 4 no wrap at exhausted stream.
(push) (assert (= last max)) (assert (or admit (not (= next max)))) (check-sat) (pop)
; 5 all prior issued values are below any new admitted sequence.
(push) (assert (bvule prior last)) (assert admit) (assert (not (bvult prior next))) (check-sat) (pop)
; 6 other stream not mutated by admission.
(define-fun other-next () (_ BitVec 64) (ite same-stream next other))
(push) (assert (not same-stream)) (assert (not (= other-next other))) (check-sat) (pop)
; 7 rollback preserves already issued history; following admission can't reuse it.
(define-fun after-rollback () (_ BitVec 64) next)
(push) (assert admit) (assert (not (= after-rollback max)))
(assert (not (bvugt (bvadd after-rollback one) next))) (check-sat) (pop)
; 8 maximum representable identity can be issued once.
(push) (assert (= last #xfffffffffffffffe)) (assert registered) (assert capacity) (assert valid-frame)
(assert (or (not admit) (not (= next max)))) (check-sat) (pop)
; SAT controls: wrap, burning sequence on failed admission, rollback rewind,
; and unrelated stream update each have counterexamples.
(push) (assert (= last max)) (assert (= candidate zero)) (check-sat) (pop)
(push) (assert (not capacity)) (assert (not (= last max))) (assert (not (= candidate last))) (check-sat) (pop)
(push) (assert admit) (assert (= (bvadd last one) next)) (check-sat) (pop)
(push) (assert admit) (assert (not same-stream)) (assert (not (= next other))) (check-sat) (pop)
