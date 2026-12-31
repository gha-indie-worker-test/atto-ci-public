(set-logic QF_BV)
(declare-const sp (_ BitVec 64))
(declare-const frame (_ BitVec 64))
(declare-const cond (_ BitVec 8))
(declare-const yes (_ BitVec 64))
(declare-const no (_ BitVec 64))
(define-fun lowered () (_ BitVec 64) (bvsub sp frame))
(assert (bvule frame (_ bv1040 64)))
(assert (= (bvand frame (_ bv15 64)) (_ bv0 64)))
(assert (bvuge sp frame))
(assert (or (= cond #x00) (= cond #x01)))
; Balanced frame restoration and stack alignment residue.
(push)(assert (distinct (bvadd lowered frame) sp))(check-sat)(pop)
(push)(assert (distinct (bvand lowered (_ bv15 64)) (bvand sp (_ bv15 64))))(check-sat)(pop)
; Selected edge implements the canonical Boolean branch.
(define-fun selected () (_ BitVec 64) (ite (distinct cond #x00) yes no))
(push)(assert (= cond #x01))(assert (distinct selected yes))(check-sat)(pop)
(push)(assert (= cond #x00))(assert (distinct selected no))(check-sat)(pop)
; Four halfword materialization round trips all 64-bit literal bits.
(define-fun rebuilt () (_ BitVec 64) (concat ((_ extract 63 48) yes) ((_ extract 47 32) yes) ((_ extract 31 16) yes) ((_ extract 15 0) yes)))
(push)(assert (distinct rebuilt yes))(check-sat)(pop)
; Negative controls: missing epilogue and wrong selected edge.
(push)(assert (distinct frame (_ bv0 64)))(assert (distinct lowered sp))(check-sat)(pop)
(push)(assert (= cond #x01))(assert (distinct yes no))(assert (distinct no selected))(check-sat)(pop)
