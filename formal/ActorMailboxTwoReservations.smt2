; Two allocations sharing sender and receiver quotas. Serialized atomic operations.
; Phase 0 sender-local, 1 queued with refund reservation, 2 receiver-local.
; Authenticated settlement and available actors assumed. Not a production runtime proof.
(set-logic QF_LIA)
(declare-const p Int)
(declare-const q Int)
(declare-const a Int)
(declare-const b Int)
(declare-const s Int)
(declare-const r Int)
(declare-const sc Int)
(declare-const rc Int)
(declare-const gc Int)
(declare-const d Int)
(declare-const op Int) ; send/cancel/deliver first, send/cancel/deliver second, allocate sender/receiver
(define-fun mx () Int 9223372036854775807)
(define-fun sq ((x Int) (y Int) (u Int)) Int (+ u (ite (= x 2) 0 a) (ite (= y 2) 0 b)))
(define-fun rq ((x Int) (y Int) (v Int)) Int (+ v (ite (= x 0) 0 a) (ite (= y 0) 0 b)))
(define-fun phys ((u Int) (v Int)) Int (+ u v a b))
(define-fun inv ((x Int) (y Int) (u Int) (v Int)) Bool
 (and (<= 0 x) (<= x 2) (<= 0 y) (<= y 2) (<= 0 u) (<= 0 v)
      (<= (sq x y u) sc) (<= (rq x y v) rc) (<= (phys u v) gc)))
(assert (and (<= 1 a) (<= 1 b) (<= 1 d) (<= d mx) (<= 0 sc) (<= sc gc)
 (<= 0 rc) (<= rc gc) (<= gc mx) (<= 0 op) (<= op 7) (inv p q s r)))
(define-fun send1 () Bool (and (= op 0) (= p 0) (<= a (- rc (rq p q r)))))
(define-fun cancel1 () Bool (and (= op 1) (= p 1)))
(define-fun deliver1 () Bool (and (= op 2) (= p 1)))
(define-fun send2 () Bool (and (= op 3) (= q 0) (<= b (- rc (rq p q r)))))
(define-fun cancel2 () Bool (and (= op 4) (= q 1)))
(define-fun deliver2 () Bool (and (= op 5) (= q 1)))
(define-fun allocS () Bool (and (= op 6) (<= d (- sc (sq p q s))) (<= d (- gc (phys s r)))))
(define-fun allocR () Bool (and (= op 7) (<= d (- rc (rq p q r))) (<= d (- gc (phys s r)))))
(define-fun np () Int (ite send1 1 (ite cancel1 0 (ite deliver1 2 p))))
(define-fun nq () Int (ite send2 1 (ite cancel2 0 (ite deliver2 2 q))))
(define-fun ns () Int (ite allocS (+ s d) s))
(define-fun nr () Int (ite allocR (+ r d) r))
; Inductive safety and physical charge conservation.
(push)(assert (not (inv np nq ns nr)))(check-sat)(pop)
(push)(assert (distinct (phys ns nr) (+ (phys s r) (ite (or allocS allocR) d 0))))(check-sat)(pop)
; Independent settlement cannot consume the other allocation's phase.
(push)(assert (or cancel1 deliver1))(assert (distinct nq q))(check-sat)(pop)
(push)(assert (or cancel2 deliver2))(assert (distinct np p))(check-sat)(pop)
; Cancelling either queued allocation leaves the sender charge unchanged.
(push)(assert (or cancel1 cancel2))(assert (distinct (sq np nq ns) (sq p q s)))(check-sat)(pop)
; With both queued, either authenticated cancellation is possible at full sender quota.
(push)(assert (= p 1))(assert (= q 1))(assert (= (sq p q s) sc))(assert cancel1)(check-sat)(pop)
(push)(assert (= p 1))(assert (= q 1))(assert (= (sq p q s) sc))(assert cancel2)(check-sat)(pop)
; Missing second reservation from admission can break the true sender cap.
(push)(assert (= p 1))(assert (= q 1))(assert (= op 6))(assert (<= d (- sc s a)))
 (assert (<= d (- gc (phys s r))))(assert (> (sq p q (+ s d)) sc))(check-sat)(pop)
; Double-counting queued physical bytes rejects a legal transfer at global capacity.
(push)(assert send2)(assert (= (phys s r) gc))(assert (> (+ (phys s r) b) gc))(check-sat)(pop)
