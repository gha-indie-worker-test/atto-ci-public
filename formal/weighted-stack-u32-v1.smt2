; Abstract checked u32 stack-budget arithmetic. No physical frame derivation.
(set-logic QF_BV)
(declare-const frame (_ BitVec 32))
(declare-const edge (_ BitVec 32))
(declare-const child (_ BitVec 32))
(declare-const cap (_ BitVec 32))
(define-fun aligned () (_ BitVec 32) (bvand (bvadd frame (_ bv15 32)) #xfffffff0))
(define-fun safe-align () Bool (bvule frame #xfffffff0))
(define-fun safe-edge () Bool (bvule edge (bvsub #xffffffff child)))
(define-fun phase () (_ BitVec 32) (bvadd edge child))
(define-fun admitted () Bool (and safe-align safe-edge (bvule aligned cap) (bvule phase (bvsub cap aligned))))
(define-fun wide ((x (_ BitVec 32))) (_ BitVec 34) ((_ zero_extend 2) x))
; Alignment neither wraps nor rounds down under its guard.
(push) (assert safe-align) (assert (bvult aligned frame)) (check-sat) (pop)
(push) (assert safe-align) (assert (bvugt (bvsub aligned frame) (_ bv15 32))) (check-sat) (pop)
; Guarded edge composition equals mathematical addition.
(push) (assert safe-edge) (assert (not (= (wide phase) (bvadd (wide edge) (wide child))))) (check-sat) (pop)
; Final composition stays within the cap without arithmetic wrap.
(push) (assert admitted) (assert (not (= (wide (bvadd aligned phase)) (bvadd (wide aligned) (bvadd (wide edge) (wide child)))))) (check-sat) (pop)
(push) (assert admitted) (assert (bvugt (bvadd aligned phase) cap)) (check-sat) (pop)
; Exact fit is admitted under the earlier arithmetic guards.
(push) (assert safe-align) (assert safe-edge) (assert (= (bvadd (wide aligned) (wide phase)) (wide cap))) (assert (not admitted)) (check-sat) (pop)
; Controls demonstrate why checked arithmetic matters.
(push) (assert (not safe-align)) (assert (bvult aligned frame)) (check-sat) (pop)
(push) (assert (not safe-edge)) (assert (not (= (wide phase) (bvadd (wide edge) (wide child))))) (check-sat) (pop)
