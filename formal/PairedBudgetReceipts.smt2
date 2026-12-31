; Atomic paired reservation and receipt refund, one step, mathematical integers.
(set-logic QF_LIA)
(declare-const tc Int)(declare-const pc Int)
(declare-const t Int)(declare-const p Int)(declare-const n Int)
(declare-const alias Bool)(declare-const released Bool)
(assert (and (>= tc t 0) (>= pc p 0) (> n 0)
             (=> alias (and (= tc pc) (= t p)))))
(define-fun admit () Bool (and (<= n (- tc t)) (<= n (- pc p))))
(define-fun t1 () Int (ite admit (+ t n) t))
(define-fun p1 () Int (ite admit (+ p n) p))
; Atomic admission maintains both bounds and failure neutrality.
(push)(assert (or (> t1 tc) (> p1 pc) (< t1 0) (< p1 0)))(check-sat)(pop)
(push)(assert (not admit))(assert (or (distinct t1 t) (distinct p1 p)))(check-sat)(pop)
; Aliased ledger contributes once, not twice.
(push)(assert alias)(assert admit)(assert (or (distinct t1 p1) (distinct (- t1 t) n)))(check-sat)(pop)
; Live exact receipt can be refunded once; peer charges remain.
(declare-const tr Int)(declare-const pr Int)
(assert (and (>= tr 0) (>= pr 0) (<= (+ tr n) tc) (<= (+ pr n) pc)
             (=> alias (= tr pr))))
(define-fun t2 () Int (ite released tr (+ tr n)))
(define-fun p2 () Int (ite released pr (+ pr n)))
(define-fun refund_t () Int (ite released t2 (- t2 n)))
(define-fun refund_p () Int (ite released p2 (- p2 n)))
(push)(assert (or (distinct refund_t tr) (distinct refund_p pr) (< refund_t 0) (< refund_p 0)))(check-sat)(pop)
; Replaying a released receipt leaves peer charges intact.
(push)(assert released)(assert (or (distinct refund_t t2) (distinct refund_p p2)))(check-sat)(pop)
; Mutants: sequential debit without rollback, alias double charge, replay refund.
(push)(assert (<= n (- tc t)))(assert (> n (- pc p)))(assert (distinct (+ t n) t))(check-sat)(pop)
(push)(assert alias)(assert admit)(assert (> (+ t n n) tc))(check-sat)(pop)
(push)(assert released)(assert (>= tr n))(assert (< (- tr n) tr))(check-sat)(pop)
