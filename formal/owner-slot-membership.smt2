; Pointwise multiplicity induction, arbitrary positive integer capacity.
; Abstract arrays of counts, not refinement of a concrete free stack or ring.
(set-logic QF_AUFLIA)
(declare-const N Int)
(declare-const x Int)
(declare-const s Int)
(declare-const P (Array Int Int))
(declare-const F (Array Int Int))
(declare-const Q (Array Int Int))
(declare-const a Int)
; phases: free=0, reserved=1, ready=2, active=3, exhausted=4
(define-fun in-range ((i Int)) Bool (and (<= 0 i) (< i N)))
(define-fun valid ((i Int) (p Int) (f Int) (q Int) (active Int)) Bool
 (and (or (= active (- 1)) (in-range active))
  (ite (in-range i)
   (and (<= 0 p) (<= p 4)
    (= f (ite (= p 0) 1 0)) (= q (ite (= p 2) 1 0))
    (= (= active i) (= p 3)))
   (and (= f 0) (= q 0)))))
(define-fun inv ((i Int) (pp (Array Int Int)) (ff (Array Int Int)) (qq (Array Int Int)) (active Int)) Bool
 (valid i (select pp i) (select ff i) (select qq i) active))
(assert (> N 0))
; Initial abstract counts at an arbitrary index (including out of range).
(push)(assert (not (valid x 0 (ite (in-range x) 1 0) 0 (- 1))))(check-sat)(pop)
; Inductive hypotheses at arbitrary observation index and selected slot.
(assert (inv x P F Q a))(assert (inv s P F Q a))(assert (in-range s))
; Reserve: remove one free occurrence.
(push)(assert (= (select P s) 0))
(assert (not (inv x (store P s 1) (store F s (- (select F s) 1)) Q a)))(check-sat)(pop)
; Publish: append one ready occurrence.
(push)(assert (= (select P s) 1))
(assert (not (inv x (store P s 2) F (store Q s (+ (select Q s) 1)) a)))(check-sat)(pop)
; Cancel: reusable or exhausted release.
(push)(assert (= (select P s) 1))
(assert (not (inv x (store P s 0) (store F s (+ (select F s) 1)) Q a)))(check-sat)(pop)
(push)(assert (= (select P s) 1))
(assert (not (inv x (store P s 4) F Q a)))(check-sat)(pop)
; Dispatch: remove one ready occurrence, install sole active slot.
(push)(assert (= (select P s) 2))(assert (= a (- 1)))
(assert (not (inv x (store P s 3) F (store Q s (- (select Q s) 1)) s)))(check-sat)(pop)
; Finish: active slot only, reusable or exhausted release.
(push)(assert (= a s))
(assert (not (inv x (store P s 0) (store F s (+ (select F s) 1)) Q (- 1))))(check-sat)(pop)
(push)(assert (= a s))
(assert (not (inv x (store P s 4) F Q (- 1))))(check-sat)(pop)
; Negative controls: omitted pop, duplicate free push, exhausted reinsert,
; omitted ready removal, second active dispatch.
(push)(assert (= (select P s) 0))(assert (not (inv x (store P s 1) F Q a)))(check-sat)(pop)
(push)(assert (= (select P s) 1))(assert (not (inv x (store P s 0) (store F s (+ (select F s) 2)) Q a)))(check-sat)(pop)
(push)(assert (= (select P s) 1))(assert (not (inv x (store P s 4) (store F s (+ (select F s) 1)) Q a)))(check-sat)(pop)
(push)(assert (= (select P s) 2))(assert (= a (- 1)))(assert (not (inv x (store P s 3) F Q s)))(check-sat)(pop)
(push)(assert (= (select P s) 2))(assert (in-range a))(assert (= x a))(assert (not (inv x (store P s 3) F (store Q s (- (select Q s) 1)) s)))(check-sat)(pop)
