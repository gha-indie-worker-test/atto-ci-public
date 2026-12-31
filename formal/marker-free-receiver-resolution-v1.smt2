(set-logic QF_LIA)
; Abstract receiver-resolution contract, not a proof of the Rust parser.
; Receiver: 0 local callable, 1 declared global callable, 2 ordinary local member, 3 unresolved.
; Action: 0 reject, 1 invoke, 2 ordinary expression.
(declare-const receiver Int)
(declare-const delimited Bool)
(declare-const signed Bool)
(declare-const ordinary_available Bool)
(declare-const args_valid Bool)
(declare-const arity Int)
(declare-const expected Int)
(assert (and (<= 0 receiver) (<= receiver 3) (<= 0 arity) (<= 0 expected)))
(define-fun callable () Bool (or (= receiver 0) (= receiver 1)))
(define-fun plan () Int (ite callable (ite delimited 1 0) (ite (and (= receiver 2) signed ordinary_available) 2 0)))
(define-fun emitted () Int (ite (= plan 1) (ite (and args_valid (= arity expected)) 1 0) plan))
; An accepted call always has its own explicit boundary.
(push) (assert (and (= emitted 1) (not delimited))) (check-sat) (pop)
; A numeric member never selects the callable arm, even with a global homonym.
(push) (assert (and (= receiver 2) (= plan 1))) (check-sat) (pop)
; Invalid callable arguments cannot fall back to ordinary member evaluation.
(push) (assert (and callable (or (not args_valid) (not (= arity expected))) (= emitted 2))) (check-sat) (pop)
; Unknown receiver cannot emit either candidate.
(push) (assert (and (= receiver 3) (not (= emitted 0)))) (check-sat) (pop)
; Ordinary signed expression preserves its preexisting terminator policy.
(push) (assert (and (= receiver 2) signed ordinary_available (not delimited) (not (= emitted 2)))) (check-sat) (pop)
; Mutant witnesses: relaxing boundary, ignoring local shadow, retrying alternate.
(push) (assert (and callable (not delimited) args_valid (= arity expected))) (check-sat) (pop)
(push) (assert (and (= receiver 2) signed ordinary_available delimited args_valid (= arity expected))) (check-sat) (pop)
(push) (assert (and callable delimited ordinary_available (not args_valid))) (check-sat) (pop)
