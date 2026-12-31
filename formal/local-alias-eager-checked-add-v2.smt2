; MODEL_ONLY: fixed scalar local initialization with signed checked add.
; Prove a staged SSA model preserves success, trap, and publication even when
; the initialized local is unused. This is not compiler-to-model refinement.
(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const previous (_ BitVec 64))
(declare-const used Bool)
(declare-const occupied Bool)
(declare-const type-ok Bool)
(define-fun sum () (_ BitVec 64) (bvadd a b))
; Source: mathematical 65-bit signed sum fits exactly in 64 bits.
(define-fun wide () (_ BitVec 65) (bvadd ((_ sign_extend 1) a) ((_ sign_extend 1) b)))
(define-fun source-ok () Bool (= wide ((_ sign_extend 1) sum)))
(define-fun admit () Bool (and (not occupied) type-ok))
(define-fun source-trap () Bool (and admit (not source-ok)))
(define-fun source-publish () Bool (and admit source-ok))
(define-fun source-result () (_ BitVec 64) (ite (and source-publish used) sum previous))
; Target: overflow iff operand sign bits agree and result sign differs.
(define-fun sign ((x (_ BitVec 64))) (_ BitVec 1) ((_ extract 63 63) x))
(define-fun overflow () Bool (and (= (sign a) (sign b)) (not (= (sign a) (sign sum)))))
(define-fun target-stage () (_ BitVec 2) (ite (not admit) #b00 (ite overflow #b01 #b10)))
(define-fun target-trap () Bool (= target-stage #b01))
(define-fun target-publish () Bool (= target-stage #b10))
(define-fun target-evals () (_ BitVec 2) (ite (= target-stage #b00) #b00 #b01))
(define-fun target-result () (_ BitVec 64) (ite (and target-publish used) sum previous))
; Eight independent counterexample queries.
(push) (assert (not (= source-ok (not overflow)))) (check-sat) (pop)
(push) (assert (not (= source-trap target-trap))) (check-sat) (pop)
(push) (assert (not (= source-publish target-publish))) (check-sat) (pop)
(push) (assert (not (= source-result target-result))) (check-sat) (pop)
(push) (assert (and admit (not (= target-evals #b01)))) (check-sat) (pop)
(push) (assert (and (not admit) (or target-publish target-trap (not (= target-evals #b00))))) (check-sat) (pop)
(push) (assert (and target-trap (or target-publish (not (= target-result previous))))) (check-sat) (pop)
(push) (assert (and (not used) (not (= target-trap source-trap)))) (check-sat) (pop)
; Five nonvacuity/defect witnesses: dropping unused trapping additions,
; wrapping instead of checking, publication before validation, success,
; and negative underflow. Each must be SAT.
(push) (assert (and (not used) source-trap)) (check-sat) (pop)
(push) (assert (and admit overflow (not (= sum previous)))) (check-sat) (pop)
(push) (assert (and occupied type-ok source-ok (not (= sum previous)))) (check-sat) (pop)
(push) (assert (and used source-publish (not (= source-result previous)))) (check-sat) (pop)
(push) (assert (and admit overflow (= (sign a) #b1) (= (sign b) #b1))) (check-sat) (pop)
