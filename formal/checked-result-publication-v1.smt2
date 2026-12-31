; Abstract signed i64 addition/subtraction and transactional result publication.
; Inputs are pure values; the modeled output slot is valid and exclusively owned.
; No proof of machine-code lowering, memory ownership or concurrent execution.
(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const before (_ BitVec 64))
(declare-const subtract Bool)
(define-fun narrow () (_ BitVec 64)
  (ite subtract (bvsub a b) (bvadd a b)))
(define-fun wide () (_ BitVec 65)
  (ite subtract (bvsub ((_ sign_extend 1) a) ((_ sign_extend 1) b))
                (bvadd ((_ sign_extend 1) a) ((_ sign_extend 1) b))))
(define-fun overflow () Bool
  (not (= wide ((_ sign_extend 1) ((_ extract 63 0) wide)))))
(define-fun sign-overflow () Bool
  (= #b1 ((_ extract 63 63)
    (ite subtract (bvand (bvxor a b) (bvxor a narrow))
                  (bvand (bvxor a narrow) (bvxor b narrow))))))
(define-fun status () (_ BitVec 1) (ite sign-overflow #b1 #b0))
(define-fun after () (_ BitVec 64) (ite (= status #b0) narrow before))
; 1. Truncated mathematical result equals machine wrapping arithmetic.
(push) (assert (not (= narrow ((_ extract 63 0) wide)))) (check-sat) (pop)
; 2. Independent sign-bit overflow detection agrees with widened arithmetic.
(push) (assert (not (= sign-overflow overflow))) (check-sat) (pop)
; 3. Failure status agrees with the language-level overflow condition.
(push) (assert (not (= (= status #b1) overflow))) (check-sat) (pop)
; 4. Success publishes the exact representable signed result.
(push) (assert (not overflow))
(assert (not (= ((_ sign_extend 1) after) wide))) (check-sat) (pop)
; 5. Failure leaves the existing output value unchanged.
(push) (assert overflow) (assert (not (= after before))) (check-sat) (pop)
; 6. Checked subtraction retains the original operand order on success.
(push) (assert subtract) (assert (not overflow))
(assert (not (= ((_ sign_extend 1) after)
               (bvsub ((_ sign_extend 1) a) ((_ sign_extend 1) b)))))
(check-sat) (pop)
; 7. Control: treating wrapping arithmetic as success can lose an overflow.
(push) (assert overflow) (check-sat) (pop)
; 8. Control: unconditional output publication can change the slot on error.
(push) (assert overflow) (assert (not (= narrow before))) (check-sat) (pop)
; 9. Control: reversing the operands can change a representable result.
(push) (assert subtract) (assert (not overflow))
(assert (not (= narrow (bvsub b a)))) (check-sat) (pop)
