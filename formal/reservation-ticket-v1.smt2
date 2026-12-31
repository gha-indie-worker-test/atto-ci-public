; Abstract one-slot reservation ticket. Transitions are atomic by assumption.
; No runtime, concurrency refinement, or global uniqueness claim.
(set-logic QF_LIA)
(declare-const B Int)
(declare-const R Int)
(declare-const F Int)
(declare-const G Int)
(declare-const M Int)
(declare-const O Int)
(declare-const A Int)
(declare-const L Bool)
(declare-const Q Int)
(declare-const P Int)
(declare-const T Int)
(declare-const U Int)
(define-fun inv ((f Int) (g Int) (o Int) (a Int) (l Bool)) Bool
  (and (<= 0 R) (<= R B) (<= 0 f) (= (+ R f a) B)
       (<= 0 g) (<= g M) (< 0 M)
       (ite l (and (> g 0) (> o 0) (> a 0)) (and (= o 0) (= a 0)))))
(define-fun reserve-ok () Bool
  (and (not L) (< G M) (> P 0) (> Q 0) (<= Q F)))
(define-fun release-ok ((g Int) (o Int) (l Bool) (t Int) (u Int)) Bool
  (and l (= g t) (= o u)))
(assert (inv F G O A L))
; 1: successful reservation preserves all invariants.
(push) (assert reserve-ok)
(assert (not (inv (- F Q) (+ G 1) P Q true))) (check-sat) (pop)
; 2: matching release restores capacity and preserves generation.
(push) (assert (release-ok G O L T U))
(assert (not (inv (+ F A) G 0 0 false))) (check-sat) (pop)
; 3: repeated release of the same ticket must fail.
(push) (assert (release-ok G O L T U))
(assert (release-ok G 0 false T U)) (check-sat) (pop)
; 4: a released ticket cannot match the next allocation, even to the same owner.
(push) (assert (release-ok G O L T U)) (assert (< G M))
(assert (release-ok (+ G 1) O true T U)) (check-sat) (pop)
; 5: mismatched owner is rejected.
(push) (assert (distinct O U)) (assert (release-ok G O L T U)) (check-sat) (pop)
; 6: generation exhaustion rejects new reservations instead of wrapping.
(push) (assert (= G M)) (assert reserve-ok) (check-sat) (pop)
; 7: successful reservation followed by release restores free capacity.
(push) (assert reserve-ok) (assert (distinct (+ (- F Q) Q) F)) (check-sat) (pop)
; 8: nonvacuity: exact-fit reservation is allowed.
(push) (assert reserve-ok) (assert (= F Q)) (check-sat) (pop)
; 9: mutation: reset generation on reuse admits the old ticket.
(push) (assert (release-ok G O L T U)) (assert (< G M))
(assert (release-ok G O true T U)) (check-sat) (pop)
; 10: mutation: omit live check and retain old owner/ticket, allowing duplicate release.
(push) (assert (release-ok G O L T U))
(assert (= G T)) (assert (= O U)) (assert (not (release-ok G O false T U))) (check-sat) (pop)
; 11: mutation: generation-only release admits a different owner.
(push) (assert L) (assert (= G T)) (assert (> U 0)) (assert (distinct O U))
(assert (not (release-ok G O L T U))) (check-sat) (pop)
