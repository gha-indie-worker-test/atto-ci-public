; Model-only bitvector proof for scalar lifted call composition.
; Mathematical signed add/sub use a 65-bit exact intermediate. The candidate
; uses 64-bit modular result plus independent sign-bit overflow predicates.
; No claim of compiler extraction or machine-code refinement.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const op1 Bool)
(declare-const op2 Bool)
(define-fun wide ((a (_ BitVec 64)) (b (_ BitVec 64)) (sub Bool)) (_ BitVec 65)
  (ite sub (bvsub ((_ sign_extend 1) a) ((_ sign_extend 1) b))
           (bvadd ((_ sign_extend 1) a) ((_ sign_extend 1) b))))
(define-fun low ((w (_ BitVec 65))) (_ BitVec 64) ((_ extract 63 0) w))
(define-fun ref-ok ((w (_ BitVec 65))) Bool (= w ((_ sign_extend 1) (low w))))
(define-fun narrow ((a (_ BitVec 64)) (b (_ BitVec 64)) (sub Bool)) (_ BitVec 64)
  (ite sub (bvsub a b) (bvadd a b)))
(define-fun neg ((a (_ BitVec 64))) Bool (= ((_ extract 63 63) a) #b1))
(define-fun fast-ok ((a (_ BitVec 64)) (b (_ BitVec 64)) (sub Bool)) Bool
  (not (and (ite sub (distinct (neg a) (neg b)) (= (neg a) (neg b)))
            (distinct (neg a) (neg (narrow a b sub))))))
(define-fun r1 () (_ BitVec 65) (wide x c op1))
(define-fun r2 () (_ BitVec 65) (wide (low r1) c op2))
(define-fun n1 () (_ BitVec 64) (narrow x c op1))
(define-fun n2 () (_ BitVec 64) (narrow n1 c op2))
(define-fun ref-live () Bool (and (ref-ok r1) (ref-ok r2)))
(define-fun fast-live () Bool (and (fast-ok x c op1) (fast-ok n1 c op2)))
; All signed-i64 inputs, both operation choices.
(push) (assert (distinct (ref-ok r1) (fast-ok x c op1))) (check-sat) (pop)
(push) (assert (distinct (low r1) n1)) (check-sat) (pop)
(push) (assert (distinct ref-live fast-live)) (check-sat) (pop)
(push) (assert ref-live) (assert (distinct (low r2) n2)) (check-sat) (pop)
; Nonvacuity: both operations may succeed; first and second failures reachable.
(push) (assert ref-live) (check-sat) (pop)
(push) (assert (not (ref-ok r1))) (check-sat) (pop)
(push) (assert (ref-ok r1)) (assert (not (ref-ok r2))) (check-sat) (pop)
; Dropping the first overflow check is unsound: exact add then subtract returns x.
; Unlike narrow r2 this is computed without a truncating intermediate.
(push) (assert (not op1)) (assert op2) (assert (not (ref-ok r1)))
  (assert (= (bvsub r1 ((_ sign_extend 1) c)) ((_ sign_extend 1) x))) (check-sat) (pop)
