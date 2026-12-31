; Pointwise inductive refinement over arbitrary positive integer sequence x.
; H is full history, C compact history for the same fixed stream/key.
; Authentication, non-reuse, stream scoping, and atomic transitions are assumed.
(set-logic QF_LIA)
(declare-const x Int)
(declare-const p Int)
(declare-const w Int)
(declare-const h Bool)
(declare-const c Bool)
(declare-const live Bool)
(declare-const authorized Bool)
(declare-const same-stream Bool)
(declare-const target Bool)
(declare-const capacity Bool)
(assert (> x 0))
(assert (>= p 0))
(assert (>= w 0))
(assert (= c (and h (> x p))))
(assert (=> live h))
(define-fun ref-deny () Bool (or h (<= x p)))
(define-fun compact-deny () Bool (or c (<= x p)))
(define-fun admit-ref () Bool (and target capacity (not ref-deny)))
(define-fun admit-compact () Bool (and target capacity (not compact-deny)))
(define-fun seal () Bool (and authorized same-stream (> w p)))
(define-fun p-next () Int (ite seal w p))
(define-fun c-seal () Bool (and c (> x p-next)))
; 1: admission-equivalence inductive invariant.
(push) (assert (not (= admit-ref admit-compact))) (check-sat) (pop)
; 2: reserve preserves relation.
(push) (assert (not (= (or c admit-compact) (and (or h admit-ref) (> x p))))) (check-sat) (pop)
; 3: reserve establishes live implies history, even if no action.
(push) (assert (not (=> (or live admit-ref) (or h admit-ref)))) (check-sat) (pop)
; 4: prefix seal preserves compact/full relationship for arbitrary x.
(push) (assert (not (= c-seal (and h (> x p-next))))) (check-sat) (pop)
; 5: prefix is monotone.
(push) (assert (< p-next p)) (check-sat) (pop)
; 6: unauthorized/foreign seal stutters.
(push) (assert (or (not authorized) (not same-stream))) (assert (or (not (= p-next p)) (not (= c-seal c)))) (check-sat) (pop)
; 7: retired identities cannot be admitted again after any seal.
(push) (assert ref-deny) (assert (not (or c-seal (<= x p-next)))) (check-sat) (pop)
; 8: retirement of live reservation/queue entry preserves historical deny.
; Live mapping is a separate state variable; retirement never deletes history.
(push) (assert live) (assert (not compact-deny)) (check-sat) (pop)
; 9: initial empty histories satisfy relation for all positive x and p=0.
(push) (assert (= p 0)) (assert (not h)) (assert (not c)) (assert (not (= c (and h (> x p))))) (check-sat) (pop)
; Negative controls: each weakened definition must admit a counterexample.
; 10: ignore prefix in admission.
(push) (assert (not (= ref-deny c))) (check-sat) (pop)
; 11: clear unrelated tombstones on seal.
(push) (assert seal) (assert (and h (> x p-next))) (check-sat) (pop)
; 12: dropping live mappings while compacting is unsafe.
(push) (assert seal) (assert live) (assert (<= x p-next)) (check-sat) (pop)
; 13: accepting a foreign seal would advance unrelated prefix.
(push) (assert authorized) (assert (not same-stream)) (assert (> w p)) (check-sat) (pop)
; 14: accepting an unauthenticated seal would advance prefix.
(push) (assert (not authorized)) (assert same-stream) (assert (> w p)) (check-sat) (pop)
; 15: maximum seen is not a certified prefix: unseen lower sequence may be legal.
(push) (assert (> w x)) (assert (> x p)) (assert (not h)) (assert (not authorized)) (assert (not ref-deny)) (check-sat) (pop)
