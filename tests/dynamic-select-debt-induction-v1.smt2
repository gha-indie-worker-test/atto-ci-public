; Serialized two-generation accounting with unbounded integer invocation counts.
; Logical settlement transfers debt to ACK-pending; only physical ACK refunds.
(set-logic QF_LIA)
(declare-const current Int)
(declare-const p0 Int)
(declare-const p1 Int)
(declare-const a0 Int)
(declare-const a1 Int)
(declare-const r0 Int)
(declare-const r1 Int)
(declare-const debt Int)
(declare-const cap Int)
(declare-const gen Int)
(declare-const op Int)
; p = not logically terminal; a = ACK-pending; r = descriptor references.
(define-fun inv ((c Int)(p Int)(q Int)(a Int)(b Int)(x Int)(y Int)(d Int)) Bool
 (and (<= 0 c 1) (>= p 0) (>= q 0) (>= a 0) (>= b 0)
      (= x (+ p a (ite (= c 0) 1 0)))
      (= y (+ q b (ite (= c 1) 1 0)))
      (= d (+ p q a b)) (<= 0 d cap)))
(assert (> cap 0))
(assert (inv current p0 p1 a0 a1 r0 r1 debt))
(assert (<= 0 gen 1))
; op: admit=0, settle=1, physical ACK=2, publish next generation=3.
(define-fun pending () Int (ite (= gen 0) p0 p1))
(define-fun acking () Int (ite (= gen 0) a0 a1))
(define-fun enabled () Bool
 (or (and (= op 0) (= gen current) (< debt cap))
     (and (= op 1) (> pending 0))
     (and (= op 2) (> acking 0))
     (and (= op 3) (= current 0))))
(define-fun admit () Int (ite (and enabled (= op 0)) 1 0))
(define-fun settle () Int (ite (and enabled (= op 1)) 1 0))
(define-fun ack () Int (ite (and enabled (= op 2)) 1 0))
(define-fun publish () Int (ite (and enabled (= op 3)) 1 0))
(define-fun cn () Int (+ current publish))
(define-fun pn0 () Int (+ p0 (ite (= gen 0) (- admit settle) 0)))
(define-fun pn1 () Int (+ p1 (ite (= gen 1) (- admit settle) 0)))
(define-fun an0 () Int (+ a0 (ite (= gen 0) (- settle ack) 0)))
(define-fun an1 () Int (+ a1 (ite (= gen 1) (- settle ack) 0)))
(define-fun rn0 () Int (- (+ r0 (ite (= gen 0) (- admit ack) 0)) publish))
(define-fun rn1 () Int (+ r1 (ite (= gen 1) (- admit ack) 0) publish))
(define-fun dn () Int (+ debt (- admit ack)))
; 1: initial cache owns exactly one descriptor, no invocation debt.
(push) (assert (not (inv 0 0 0 0 0 1 0 0))) (check-sat) (pop)
; 2: arbitrary next step preserves exact counts (including denied steps).
(push) (assert (not (inv cn pn0 pn1 an0 an1 rn0 rn1 dn))) (check-sat) (pop)
; 3: denial is a full state stutter.
(push) (assert (not enabled)) (assert (or (distinct cn current) (distinct pn0 p0) (distinct pn1 p1) (distinct an0 a0) (distinct an1 a1) (distinct rn0 r0) (distinct rn1 r1) (distinct dn debt))) (check-sat) (pop)
; 4: logical settlement cannot refund a physical reference or debt.
(push) (assert (= op 1)) (assert (or (distinct dn debt) (distinct rn0 r0) (distinct rn1 r1))) (check-sat) (pop)
; 5: cache publication does not consume old outstanding invocations.
(push) (assert (= op 3)) (assert (or (distinct pn0 p0) (distinct an0 a0) (distinct dn debt))) (check-sat) (pop)
; 6: physical ACK refunds exactly one unit, from the selected generation.
(push) (assert enabled) (assert (= op 2)) (assert (or (distinct dn (- debt 1)) (distinct rn0 (- r0 (ite (= gen 0) 1 0))) (distinct rn1 (- r1 (ite (= gen 1) 1 0))))) (check-sat) (pop)
; 7: old-generation admission after publication is denied.
(push) (assert (= current 1)) (assert (= gen 0)) (assert (= op 0)) (assert enabled) (check-sat) (pop)
; 8: full quota denies admission.
(push) (assert (= debt cap)) (assert (= op 0)) (assert enabled) (check-sat) (pop)
; 9: healthy old descriptor ACK after publication is reachable in invariant.
(push) (assert (= current 1)) (assert (= gen 0)) (assert (= op 2)) (assert enabled) (assert (> a0 0)) (check-sat) (pop)
; 10: defective early refund at settlement violates the invariant.
(push) (assert (= op 1)) (assert enabled) (assert (not (inv cn pn0 pn1 an0 an1 rn0 rn1 (- dn 1)))) (check-sat) (pop)
; 11: defective publication dropping all old references violates the invariant.
(push) (assert (= op 3)) (assert enabled) (assert (> (+ p0 a0) 0)) (assert (not (inv cn pn0 pn1 an0 an1 0 rn1 dn))) (check-sat) (pop)
