(set-logic QF_BV)
(declare-const c (_ BitVec 64))
(declare-const d (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(define-fun cb () Bool (= ((_ extract 0 0) c) #b1))
(define-fun db () Bool (= ((_ extract 0 0) d) #b1))
(define-fun x () (_ BitVec 64) (ite cb a b))
(define-fun y () (_ BitVec 64) (ite cb b a))
(define-fun result () (_ BitVec 64) (ite db (bvadd x y) (bvsub x y)))
(define-fun spec () (_ BitVec 64) (ite db (bvadd a b) (ite cb (bvsub a b) (bvsub b a))))
; Universal symbolic refinement under modular i64 arithmetic.
(push)(assert (distinct result spec))(check-sat)(pop)
; Boolean normalization with AND and low-bit extraction agrees.
(push)(assert (distinct cb (= (bvand c (_ bv1 64)) (_ bv1 64))))(check-sat)(pop)
(push)(assert (distinct db (= (bvand d (_ bv1 64)) (_ bv1 64))))(check-sat)(pop)
; First branch inversion is equivalent on addition paths.
(push)(assert db)(assert (distinct result (bvadd y x)))(check-sat)(pop)
; But not always on subtraction paths.
(push)(assert (not db))(assert (distinct result (bvsub y x)))(check-sat)(pop)
; Omitted phi can cause a disagreement.
(push)(assert (distinct result (ite db y (bvneg y))))(check-sat)(pop)
; Second branch inversion can cause a disagreement.
(push)(assert (distinct result (ite db (bvsub x y) (bvadd x y))))(check-sat)(pop)
; Swapping selected values in subtraction negates the result modulo 2^64.
(push)(assert (distinct (bvsub y x) (bvneg (bvsub x y))))(check-sat)(pop)
