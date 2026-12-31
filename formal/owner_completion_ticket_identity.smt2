; MODEL_ONLY: one selected slot and two distinct pump identities.
; Serialized complete/cancel transitions; not a concrete runtime proof.
(set-logic QF_LIA)
(declare-const issuer Int)
(declare-const ticket_issuer Int)
(declare-const slot Int)
(declare-const ticket_slot Int)
(declare-const generation Int)
(declare-const ticket_generation Int)
(declare-const phase Int)
(declare-const value Int)
(declare-const incoming Int)
(declare-const live Int)
(declare-const op Int)
; phases 0 free, 1 reserved, 2 ready, 3 running; ops 0 complete, 1 cancel.
(assert (and (<= 0 issuer 1) (<= 0 ticket_issuer 1)
 (<= 0 slot 65535) (<= 0 ticket_slot 65535)
 (<= 1 generation) (<= 1 ticket_generation)
 (<= 0 phase 3) (<= 0 op 1) (<= 0 live 65536)
 (=> (distinct phase 0) (> live 0))))
(define-fun allow () Bool
 (and (= issuer ticket_issuer) (= slot ticket_slot)
      (= generation ticket_generation) (= phase 1)))
(define-fun next_phase () Int (ite allow (ite (= op 0) 2 0) phase))
(define-fun next_live () Int (ite (and allow (= op 1)) (- live 1) live))
(define-fun next_value () Int (ite allow (ite (= op 0) incoming 0) value))
; 1-4: each authority dimension is necessary.
(push) (assert (distinct issuer ticket_issuer)) (assert allow) (check-sat) (pop)
(push) (assert (distinct slot ticket_slot)) (assert allow) (check-sat) (pop)
(push) (assert (distinct generation ticket_generation)) (assert allow) (check-sat) (pop)
(push) (assert (distinct phase 1)) (assert allow) (check-sat) (pop)
; 5: denial is failure-atomic.
(push) (assert (not allow))
(assert (or (distinct next_phase phase) (distinct next_live live) (distinct next_value value)))
(check-sat) (pop)
; 6-7: exact completion and cancellation transitions.
(push) (assert (and allow (= op 0)))
(assert (or (distinct next_phase 2) (distinct next_live live) (distinct next_value incoming)))
(check-sat) (pop)
(push) (assert (and allow (= op 1)))
(assert (or (distinct next_phase 0) (distinct next_live (- live 1)) (< next_live 0) (distinct next_value 0)))
(check-sat) (pop)
; 8: collision on slot and generation, foreign identity denied.
(push) (assert (and (distinct issuer ticket_issuer) (= slot ticket_slot)
 (= generation ticket_generation) (= phase 1) (not allow))) (check-sat) (pop)
; 9-10: matching live authority admits either operation.
(push) (assert (and allow (= op 0))) (check-sat) (pop)
(push) (assert (and allow (= op 1))) (check-sat) (pop)
