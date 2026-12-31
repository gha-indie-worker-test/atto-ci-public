; HOST_ONLY: one allocated temporal heap slot plus arbitrary peer byte totals.
; Retention of physical host leases is not permission for a guest loan to suspend.
(set-logic QF_LIA)
(declare-const E Int) ; immutable positive payload extent
(declare-const cap Int)
(declare-const r Int)
(declare-const w Int)
(declare-const phase Int) ; 0 live, 1 draining, 2 reclaimed
(declare-const open Bool)
(declare-const peerLive Int)
(declare-const peerRetiring Int)
(declare-const live Int)
(declare-const retiring Int)
(declare-const charged Int)
(declare-const op Int)
(define-fun inv ((R Int) (W Int) (P Int) (O Bool) (L Int) (T Int) (C Int)) Bool
 (and (> E 0) (> cap 0) (<= 0 R) (<= 0 W 1) (<= (+ R W) cap)
      (=> (= W 1) (= R 0)) (<= 0 P 2)
      (=> (= P 1) (> (+ R W) 0)) (=> (= P 2) (= (+ R W) 0))
      (=> (= P 0) O) (<= 0 peerLive) (<= 0 peerRetiring)
      (= L (+ peerLive (ite (= P 0) E 0)))
      (= T (+ peerRetiring (ite (= P 1) E 0))) (= C (+ L T))))
; acquire read, acquire write, release read, release write, destroy, seal slot.
; Seal is a per-slot projection of a larger atomic heap STOP; peer totals are
; fixed only for this local step. Global STOP folds over all such projections.
(define-fun enabled () Bool
 (or (and (= op 0) open (= phase 0) (= w 0) (< r cap))
     (and (= op 1) open (= phase 0) (= (+ r w) 0))
     (and (= op 2) (> r 0)) (and (= op 3) (= w 1))
     (and (= op 4) open (= phase 0)) (and (= op 5) open)))
(define-fun r2 () Int (+ r (ite (= op 0) 1 0) (- (ite (= op 2) 1 0))))
(define-fun w2 () Int (+ w (ite (= op 1) 1 0) (- (ite (= op 3) 1 0))))
(define-fun draining2 () Bool (or (= phase 1) (and (= phase 0) (or (= op 4) (= op 5)))))
(define-fun p2 () Int (ite (= phase 2) 2 (ite draining2 (ite (= (+ r2 w2) 0) 2 1) 0)))
(define-fun o2 () Bool (and open (not (= op 5))))
(define-fun l2 () Int (+ peerLive (ite (= p2 0) E 0)))
(define-fun t2 () Int (+ peerRetiring (ite (= p2 1) E 0)))
(define-fun c2 () Int (+ l2 t2))
(define-fun before () Bool (inv r w phase open live retiring charged))
; Initial allocation, induction, exclusion and no late admission.
(push) (assert (> E 0)) (assert (> cap 0)) (assert (>= peerLive 0)) (assert (>= peerRetiring 0))
 (assert (not (inv 0 0 0 true (+ peerLive E) peerRetiring (+ peerLive peerRetiring E)))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not (inv r2 w2 p2 o2 l2 t2 c2))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (or (= op 0) (= op 1))) (assert (or (not open) (not (= phase 0)))) (check-sat) (pop)
; Destroy/STOP cannot refund a still-pinned payload or release its loans.
(push) (assert before) (assert enabled) (assert (or (= op 4) (= op 5))) (assert (> (+ r w) 0))
 (assert (or (not (= p2 1)) (not (= c2 charged)) (not (= r2 r)) (not (= w2 w)))) (check-sat) (pop)
; Final release from draining transfers exactly this extent out of the charge.
(push) (assert before) (assert enabled) (assert (= phase 1)) (assert (or (= op 2) (= op 3))) (assert (= (+ r w) 1))
 (assert (or (not (= p2 2)) (not (= c2 (- charged E))))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= phase 1)) (assert (> (+ r2 w2) 0)) (assert (not (= c2 charged))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= phase 2)) (assert (not (= p2 2))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (> c2 charged)) (check-sat) (pop)
; Nonvacuity of all six operations and large retained charges.
(push) (assert before) (assert enabled) (assert (= op 0)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 1)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 3)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 4)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 5)) (assert (> r 1000000)) (check-sat) (pop)
; Weakened rules: early refund while pinned, and missing final refund.
(push) (assert before) (assert enabled) (assert (= op 4)) (assert (> (+ r w) 0)) (assert (not (= c2 (- charged E)))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= phase 1)) (assert (= (+ r w) 1)) (assert (or (= op 2) (= op 3))) (assert (not (= c2 charged))) (check-sat) (pop)
