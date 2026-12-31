; One reusable invocation slot; serialized operations and nonwrapping generations.
; Abstract safety only: no memory ordering, runtime refinement or liveness.
(set-logic QF_LIA)
(declare-const limit Int)
(declare-const generation Int)
(declare-const phase Int)
(declare-const debt Int)
(declare-const supplied Int)
(declare-const op Int)
; 0 idle, 1 pending, 2 awaiting physical ACK. Idle retains last generation.
(define-fun inv ((g Int)(p Int)(d Int)) Bool
 (and (<= 0 g limit) (<= 0 p 2) (= d (ite (= p 0) 0 1)) (=> (> p 0) (> g 0))))
(assert (> limit 0))
(assert (inv generation phase debt))
(assert (<= 0 op 2))
; Admit chooses the next generation; settle and ACK require exact current identity.
(define-fun admit () Bool (and (= op 0) (= phase 0) (< generation limit)))
(define-fun settle () Bool (and (= op 1) (= phase 1) (= supplied generation)))
(define-fun ack () Bool (and (= op 2) (= phase 2) (= supplied generation)))
(define-fun gn () Int (+ generation (ite admit 1 0)))
(define-fun pn () Int (ite admit 1 (ite settle 2 (ite ack 0 phase))))
(define-fun dn () Int (+ debt (ite admit 1 (ite ack (- 1) 0))))
; Initial state and inductive preservation.
(push) (assert (not (inv 0 0 0))) (check-sat) (pop)
(push) (assert (not (inv gn pn dn))) (check-sat) (pop)
; No generation wrap or reuse.
(push) (assert (< gn generation)) (check-sat) (pop)
(push) (assert admit) (assert (not (> gn generation))) (check-sat) (pop)
; Exhaustion is permanent even after physical ACK.
(push) (assert (= generation limit)) (assert (or admit (distinct gn limit))) (check-sat) (pop)
; No admission before physical settlement.
(push) (assert (> phase 0)) (assert admit) (check-sat) (pop)
; Old receipt cannot change a reused slot or refund debt.
(push) (assert (or (= op 1) (= op 2))) (assert (< supplied generation))
 (assert (or (distinct gn generation) (distinct pn phase) (distinct dn debt))) (check-sat) (pop)
; Logical settlement cannot refund debt.
(push) (assert settle) (assert (distinct dn debt)) (check-sat) (pop)
; Duplicate ACK while idle is inert.
(push) (assert (= phase 0)) (assert (= op 2)) (assert (or ack (distinct dn debt))) (check-sat) (pop)
; Exact ACK retires the debt while retaining generation history.
(push) (assert ack) (assert (or (distinct pn 0) (distinct dn 0) (distinct gn generation))) (check-sat) (pop)
; Healthy next-generation admission.
(push) (assert (> generation 0)) (assert admit) (assert (= pn 1)) (check-sat) (pop)
; Healthy final-generation ACK at exhaustion.
(push) (assert (= generation limit)) (assert ack) (assert (= pn 0)) (check-sat) (pop)
; Mutant that disregards supplied generation would refund a reused slot.
(push) (assert (= phase 2)) (assert (= op 2)) (assert (< supplied generation))
 (assert (not ack)) (assert (distinct (- debt 1) dn)) (check-sat) (pop)
; Mutant wraps generation at exhaustion and resurrects an old identity.
(push) (assert (= generation limit)) (assert (= phase 0)) (assert (= op 0))
 (assert (not admit)) (assert (< 1 generation)) (check-sat) (pop)
