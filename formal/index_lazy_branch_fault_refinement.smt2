; Lazy checked branch refinement, full signed 64-bit operands.
(set-logic QF_BV)
(declare-const guard Bool)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const d (_ BitVec 64))
(define-fun overflow ((x (_ BitVec 64)) (y (_ BitVec 64))) Bool
 (let ((z (bvadd ((_ sign_extend 1) x) ((_ sign_extend 1) y))))
 (not (= z ((_ sign_extend 1) ((_ extract 63 0) z))))))
(define-fun sign-overflow ((x (_ BitVec 64)) (y (_ BitVec 64))) Bool
 (and (= ((_ extract 63 63) x) ((_ extract 63 63) y))
      (distinct ((_ extract 63 63) x) ((_ extract 63 63) (bvadd x y)))))
; Independent widened signed arithmetic versus native sign rule.
(push)
(assert (distinct (overflow a b) (sign-overflow a b)))
(check-sat)
(pop)
; Branch-local fault agrees with source evaluation, inactive arm irrelevant.
(define-fun source-fault () Bool (ite guard (overflow a b) (overflow c d)))
(define-fun cfg-fault () Bool
 (or (and guard (sign-overflow a b)) (and (not guard) (sign-overflow c d))))
(push)
(assert (distinct source-fault cfg-fault))
(check-sat)
(pop)
; On success, the join receives exactly selected branch value.
(define-fun source-value () (_ BitVec 64) (ite guard (bvadd a b) (bvadd c d)))
(define-fun cfg-value () (_ BitVec 64) (bvadd (ite guard a c) (ite guard b d)))
(push)
(assert (not source-fault))
(assert (distinct source-value cfg-value))
(check-sat)
(pop)
; Eager evaluation falsely faults on inactive overflow.
(push)
(assert (not source-fault))
(assert (or (overflow a b) (overflow c d)))
(check-sat)
(pop)
; A swapped join operand can return the wrong value with no overflow.
(push)
(assert (not source-fault))
(assert (distinct source-value (ite guard (bvadd c d) (bvadd a b))))
(check-sat)
(pop)
