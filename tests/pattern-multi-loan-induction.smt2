; HOST MODEL ONLY: serialized single contextual slot, four simultaneous lease IDs.
; Natural-number allocation/free counters are ghost state; generation is bounded u64.
(set-logic ALL)
(declare-const owner Int)
(declare-const gen Int)
(declare-const issued (_ BitVec 4))
(declare-const active (_ BitVec 4))
(declare-const allocs Int)
(declare-const frees Int)
(declare-const ev Int)
(declare-const actor Int)
(declare-const presented Int)
(declare-const token (_ BitVec 4))
(define-fun maxgen () Int 18446744073709551615)
(define-fun live () Bool (distinct owner 0))
(define-fun auth () Bool (and live (= actor owner) (= presented gen)))
(define-fun onehot () Bool (or (= token #x1) (= token #x2) (= token #x4) (= token #x8)))
(define-fun quiet () Bool (= active #x0))
(define-fun fresh () Bool (= (bvand issued token) #x0))
(define-fun loan () Bool (and onehot (= (bvand active token) token)))
; ev: 0 alloc, 1 borrow, 2 end, 3 read through loan, 4 reclaim, 5 move.
(define-fun accept () Bool
 (or (and (= ev 0) (not live) (< gen maxgen))
     (and auth (or (and (= ev 1) onehot fresh)
                   (and (or (= ev 2) (= ev 3)) loan)
                   (and (= ev 4) quiet)
                   (and (= ev 5) quiet (< gen maxgen))))))
(define-fun birth () Bool (and accept (or (= ev 0) (= ev 5))))
(define-fun dead () Bool (and accept (= ev 4)))
(define-fun no () Int (ite dead 0 (ite birth (ite (= ev 0) actor (- 3 owner)) owner)))
(define-fun ng () Int (ite birth (+ gen 1) gen))
(define-fun ni () (_ BitVec 4) (ite birth #x0 (ite (and accept (= ev 1)) (bvor issued token) issued)))
(define-fun na () (_ BitVec 4) (ite birth #x0 (ite (and accept (= ev 1)) (bvor active token) (ite (and accept (= ev 2)) (bvand active (bvnot token)) active))))
(define-fun nallocs () Int (+ allocs (ite (and accept (= ev 0)) 1 0)))
(define-fun nfrees () Int (+ frees (ite dead 1 0)))
(define-fun inv ((o Int) (g Int) (i (_ BitVec 4)) (a (_ BitVec 4)) (ac Int) (fr Int)) Bool
 (and (<= 0 o) (<= o 2) (<= 0 g) (<= g maxgen)
      (=> (distinct o 0) (> g 0)) (= (bvand a i) a)
      (=> (= o 0) (= a #x0)) (<= 0 fr) (<= fr ac)
      (= (- ac fr) (ite (= o 0) 0 1))))
; 1: initialization.
(push) (assert (not (inv 0 0 #x0 #x0 0 0))) (check-sat) (pop)
(assert (inv owner gen issued active allocs frees))
(assert (and (<= 0 ev) (<= ev 5) (<= 1 actor) (<= actor 2)))
; 2: inductive conservation and bounds.
(push) (assert (not (inv no ng ni na nallocs nfrees))) (check-sat) (pop)
; 3: failed actions stutter, including accounting.
(push) (assert (not accept)) (assert (or (distinct no owner) (distinct ng gen) (distinct ni issued) (distinct na active) (distinct nallocs allocs) (distinct nfrees frees))) (check-sat) (pop)
; 4: reclaim or move cannot occur during any active loan.
(push) (assert accept) (assert (or (= ev 4) (= ev 5))) (assert (not quiet)) (check-sat) (pop)
; 5: foreign/stale identity cannot read or end a loan.
(push) (assert accept) (assert (or (= ev 2) (= ev 3))) (assert (not auth)) (check-sat) (pop)
; 6: ended lease cannot be reissued within the same incarnation.
(push) (assert accept) (assert (= ev 1)) (assert (not fresh)) (check-sat) (pop)
; 7: no wrap or new birth at generation exhaustion.
(push) (assert (= gen maxgen)) (assert birth) (check-sat) (pop)
; 8: ending one loan cannot change another active loan.
(push) (assert accept) (assert (= ev 2)) (assert (distinct (bvand na (bvnot token)) (bvand active (bvnot token)))) (check-sat) (pop)
; 9: only accepted reclaim increments free count; exactly one.
(push) (assert (distinct (- nfrees frees) (ite (and accept (= ev 4)) 1 0))) (check-sat) (pop)
; 10: after reclaim, next-state ownership is absent and accounting balanced.
(push) (assert dead) (assert (or (distinct no 0) (distinct nallocs nfrees))) (check-sat) (pop)
; Controls: weakened gates admit a live reclaim, reissued ended token, stale read,
; and duplicate reclaim on an empty slot respectively.
(push) (assert auth) (assert (= ev 4)) (assert (not quiet)) (check-sat) (pop)
(push) (assert auth) (assert (= ev 1)) (assert onehot) (assert (not fresh)) (assert (= (bvand active token) #x0)) (check-sat) (pop)
(push) (assert live) (assert (= actor owner)) (assert (distinct presented gen)) (assert (= ev 3)) (assert loan) (check-sat) (pop)
(push) (assert (not live)) (assert (= ev 4)) (assert quiet) (assert (not (inv owner gen issued active allocs (+ frees 1)))) (check-sat) (pop)
