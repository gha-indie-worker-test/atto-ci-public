; Ordered nested scalar subtraction: f(f(a,b),f(c,d)).
; Exact wide arithmetic is independent of the narrow sign-bit guard.
; Abstract first-fault and value equivalence, not a compiler extraction proof.
(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const d (_ BitVec 64))
(define-fun wide ((x (_ BitVec 64)) (y (_ BitVec 64))) (_ BitVec 65)
  (bvsub ((_ sign_extend 1) x) ((_ sign_extend 1) y)))
(define-fun low ((w (_ BitVec 65))) (_ BitVec 64) ((_ extract 63 0) w))
(define-fun fit ((w (_ BitVec 65))) Bool (= w ((_ sign_extend 1) (low w))))
(define-fun neg ((x (_ BitVec 64))) Bool (= ((_ extract 63 63) x) #b1))
(define-fun fast-ok ((x (_ BitVec 64)) (y (_ BitVec 64))) Bool
  (not (and (distinct (neg x) (neg y)) (distinct (neg x) (neg (bvsub x y))))))
(define-fun l () (_ BitVec 65) (wide a b))
(define-fun r () (_ BitVec 65) (wide c d))
(define-fun o () (_ BitVec 65) (wide (low l) (low r)))
(define-fun nl () (_ BitVec 64) (bvsub a b))
(define-fun nr () (_ BitVec 64) (bvsub c d))
(define-fun no () (_ BitVec 64) (bvsub nl nr))
; 0 success; 1 left fault; 2 right fault; 3 outer fault.
(define-fun ref-tag () (_ BitVec 2)
  (ite (not (fit l)) #b01 (ite (not (fit r)) #b10 (ite (not (fit o)) #b11 #b00))))
(define-fun fast-tag () (_ BitVec 2)
  (ite (not (fast-ok a b)) #b01 (ite (not (fast-ok c d)) #b10
    (ite (not (fast-ok nl nr)) #b11 #b00))))
; All input bit patterns: independent guards, first fault, and result.
(push) (assert (distinct (fit l) (fast-ok a b))) (check-sat) (pop)
(push) (assert (distinct (fit r) (fast-ok c d))) (check-sat) (pop)
(push) (assert (distinct ref-tag fast-tag)) (check-sat) (pop)
(push) (assert (= ref-tag #b00)) (assert (distinct (low o) no)) (check-sat) (pop)
(push) (assert (not (fit l))) (assert (distinct fast-tag #b01)) (check-sat) (pop)
(push) (assert (fit l)) (assert (not (fit r))) (assert (distinct fast-tag #b10)) (check-sat) (pop)
; Negative controls: right-first faults, dropped right guard, swapped operands.
(define-fun right-first-tag () (_ BitVec 2)
  (ite (not (fit r)) #b10 (ite (not (fit l)) #b01 (ite (not (fit o)) #b11 #b00))))
(define-fun omitted-right-tag () (_ BitVec 2)
  (ite (not (fit l)) #b01 (ite (not (fit o)) #b11 #b00)))
(push) (assert (distinct ref-tag right-first-tag)) (check-sat) (pop)
(push) (assert (distinct ref-tag omitted-right-tag)) (check-sat) (pop)
(push) (assert (= ref-tag #b00)) (assert (fit (wide nr nl)))
  (assert (distinct no (bvsub nr nl))) (check-sat) (pop)
; Each fault class and successful value is reachable, not a vacuous proof.
(push) (assert (= ref-tag #b00)) (check-sat) (pop)
(push) (assert (= ref-tag #b01)) (check-sat) (pop)
(push) (assert (= ref-tag #b10)) (check-sat) (pop)
(push) (assert (= ref-tag #b11)) (check-sat) (pop)
