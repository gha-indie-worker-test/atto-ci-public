; Abstract canonical packing for at most 32 scalar parameter tuples.
; 2 bits per parameter, 6-bit arity, 2-bit return tag. Not a wire ABI
; or a proof that any backend uses this representation.
(set-logic QF_BV)
(declare-const n (_ BitVec 6))
(declare-const m (_ BitVec 6))
(declare-const p (_ BitVec 64))
(declare-const q (_ BitVec 64))
(declare-const r (_ BitVec 2))
(declare-const s (_ BitVec 2))
(define-fun shift ((a (_ BitVec 6))) (_ BitVec 64) (bvshl ((_ zero_extend 58) a) (_ bv1 64)))
(define-fun valid ((a (_ BitVec 6)) (v (_ BitVec 64)) (t (_ BitVec 2))) Bool
 (and (bvule a (_ bv32 6)) (bvule t (_ bv2 2)) (= (bvlshr v (shift a)) (_ bv0 64))))
(define-fun pack ((a (_ BitVec 6)) (v (_ BitVec 64)) (t (_ BitVec 2))) (_ BitVec 72)
 (concat a (concat t v)))
(define-fun same () Bool (and (= n m) (= p q) (= r s)))
; Round-trip equivalence, exact length and return identities.
(push) (assert (valid n p r)) (assert (valid m q s)) (assert (distinct same (= (pack n p r) (pack m q s)))) (check-sat) (pop)
; Every invalid return tag is excluded.
(push) (assert (valid n p r)) (assert (= r (_ bv3 2))) (check-sat) (pop)
; Noncanonical unused parameter bits are excluded.
(push) (assert (valid n p r)) (assert (distinct (bvlshr p (shift n)) (_ bv0 64))) (check-sat) (pop)
; Zero arity admits only zero parameter payload.
(push) (assert (valid n p r)) (assert (= n (_ bv0 6))) (assert (distinct p (_ bv0 64))) (check-sat) (pop)
; 32-slot full payload is valid even with its high bit set.
(push) (assert (valid n p r)) (assert (= n (_ bv32 6))) (assert (= p #xffffffffffffffff)) (assert (= r (_ bv2 2))) (check-sat) (pop)
; Mutant drops arity: a trailing all-zero tuple becomes ambiguous.
(push) (assert (valid n p r)) (assert (valid m q s)) (assert (= n (_ bv0 6))) (assert (= m (_ bv1 6))) (assert (= p q)) (assert (= r s)) (assert (not same)) (check-sat) (pop)
; Mutant drops return tag: identical parameters, incompatible return.
(push) (assert (valid n p r)) (assert (valid m q s)) (assert (= n m)) (assert (= p q)) (assert (distinct r s)) (assert (not same)) (check-sat) (pop)
; Mutant ignores mutability bit at the first slot.
(push) (assert (valid n p r)) (assert (valid m q s)) (assert (= n (_ bv1 6))) (assert (= n m)) (assert (= r s)) (assert (= p (_ bv0 64))) (assert (= q (_ bv1 64))) (assert (= (bvand p #xfffffffffffffffe) (bvand q #xfffffffffffffffe))) (assert (not same)) (check-sat) (pop)
