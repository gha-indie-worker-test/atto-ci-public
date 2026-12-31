; Serialized two-invocation model with exact non-reused identities.
; Distinct generation/key matching is assumed; no implementation refinement.
(set-logic QF_LIA)
(declare-const p0 Int)
(declare-const p1 Int)
(declare-const g0 Int)
(declare-const g1 Int)
(declare-const target Int)
(declare-const supplied Int)
(declare-const op Int)
(declare-const debt Int)
; 0 unused, 1 pending, 2 ACK pending, 3 released.
(define-fun charged ((p Int)) Int (ite (or (= p 1) (= p 2)) 1 0))
(define-fun inv ((a Int)(b Int)(d Int)) Bool
 (and (<= 0 a 3) (<= 0 b 3) (= d (+ (charged a) (charged b)))))
(assert (inv p0 p1 debt))
(assert (and (<= 0 target 1) (<= 0 op 2) (<= 0 g0) (<= 0 g1)))
(define-fun phase () Int (ite (= target 0) p0 p1))
(define-fun generation () Int (ite (= target 0) g0 g1))
; admit, settle, physical ACK. No identity reuse in this model.
(define-fun enabled () Bool (and (= supplied generation) (= phase op)))
(define-fun n0 () Int (+ p0 (ite (and enabled (= target 0)) 1 0)))
(define-fun n1 () Int (+ p1 (ite (and enabled (= target 1)) 1 0)))
(define-fun nd () Int (+ debt (ite enabled (ite (= op 0) 1 (ite (= op 2) (- 1) 0)) 0)))
; Base and preservation.
(push) (assert (not (inv 0 0 0))) (check-sat) (pop)
(push) (assert (not (inv n0 n1 nd))) (check-sat) (pop)
; Wrong generation stutters.
(push) (assert (distinct supplied generation)) (assert (or (distinct p0 n0) (distinct p1 n1) (distinct debt nd))) (check-sat) (pop)
; ACK cannot precede settlement.
(push) (assert (= op 2)) (assert (< phase 2)) (assert enabled) (check-sat) (pop)
; Duplicate ACK cannot refund.
(push) (assert (= phase 3)) (assert (= op 2)) (assert (distinct nd debt)) (check-sat) (pop)
; Acknowledging first invocation cannot settle second.
(push) (assert (= target 0)) (assert (distinct n1 p1)) (check-sat) (pop)
; Settlement retains charge.
(push) (assert (= op 1)) (assert (distinct debt nd)) (check-sat) (pop)
; Exact ACK refunds one charge.
(push) (assert enabled) (assert (= op 2)) (assert (distinct nd (- debt 1))) (check-sat) (pop)
; Healthy ACK and two outstanding invocations.
(push) (assert (= p0 2)) (assert (= p1 1)) (assert (= target 0)) (assert (= op 2)) (assert enabled) (assert (= nd 1)) (check-sat) (pop)
; Mutant refund on duplicate ACK violates conservation.
(push) (assert (= phase 3)) (assert (= op 2)) (assert (not (inv n0 n1 (- debt 1)))) (check-sat) (pop)
; Mutant settle refunds early.
(push) (assert (= op 1)) (assert enabled) (assert (not (inv n0 n1 (- debt 1)))) (check-sat) (pop)
