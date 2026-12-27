; Finite generation epoch: never wrap or reuse a nonzero epoch.
(set-logic QF_BV)
(declare-const epoch (_ BitVec 8))
(declare-const stale (_ BitVec 8))
(declare-const drained Bool)
(define-fun advance () Bool (and drained (distinct epoch #x00) (distinct epoch #xff)))
(define-fun next () (_ BitVec 8) (ite advance (bvadd epoch #x01) epoch))
(assert (distinct epoch #x00))
; Advance never wraps, and every strictly older valid epoch remains older.
(push) (assert advance) (assert (not (bvugt next epoch))) (check-sat) (pop)
(push) (assert advance) (assert (= next #x00)) (check-sat) (pop)
(push) (assert advance) (assert (bvult stale epoch)) (assert (not (bvult stale next))) (check-sat) (pop)
(push) (assert advance) (assert (= stale epoch)) (assert (= stale next)) (check-sat) (pop)
; No advance while active or exhausted; state unchanged on denial.
(push) (assert (not drained)) (assert (distinct next epoch)) (check-sat) (pop)
(push) (assert (= epoch #xff)) (assert (distinct next epoch)) (check-sat) (pop)
; A wrapping allocator can recycle epoch 1 after exhaustion.
(push) (assert (= epoch #xff)) (assert (= (bvadd epoch #x02) #x01)) (check-sat) (pop)
; Omitting drained permits advancement with a live ticket.
(push) (assert (not drained)) (assert (distinct epoch #xff)) (assert (bvugt (bvadd epoch #x01) epoch)) (check-sat) (pop)
