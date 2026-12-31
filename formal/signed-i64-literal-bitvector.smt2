; Bit-level reference contract; not extracted from compiler IR.
(set-logic QF_BV)
(declare-const k (_ BitVec 64))
(declare-const x (_ BitVec 64))
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun min64 () (_ BitVec 64) #x8000000000000000)
(define-fun max64 () (_ BitVec 64) #x7fffffffffffffff)
(define-fun wide ((v (_ BitVec 64))) (_ BitVec 65) ((_ sign_extend 1) v))
(define-fun fits ((v (_ BitVec 65))) Bool (= v (wide ((_ extract 63 0) v))))
(define-fun literal () (_ BitVec 64) (bvneg k))
(define-fun admitted () Bool (bvsge k zero))
(define-fun addwide () (_ BitVec 65) (bvadd (wide x) (wide literal)))
(define-fun subwide () (_ BitVec 65) (bvsub (wide x) (wide literal)))
(define-fun addbits () (_ BitVec 64) (bvadd x literal))
(define-fun subbits () (_ BitVec 64) (bvsub x literal))
; Pure nonnegative integer operands may be negated with no overflow.
(push) (assert admitted) (assert (distinct (wide literal) (bvneg (wide k)))) (check-sat) (pop)
; Signed MIN must never be admitted as a runtime-negation constant operand.
(push) (assert (distinct (not (fits (bvneg (wide x)))) (= x min64))) (check-sat) (pop)
; The mathematical positive magnitude 2^63 has signed MIN bit pattern.
(push) (assert (= k min64)) (assert (distinct (bvneg ((_ zero_extend 1) k)) (wide min64))) (check-sat) (pop)
; Checked addition and subtraction preserve the selected 64-bit value if no overflow.
(push) (assert admitted) (assert (fits addwide)) (assert (distinct (wide addbits) addwide)) (check-sat) (pop)
(push) (assert admitted) (assert (fits subwide)) (assert (distinct (wide subbits) subwide)) (check-sat) (pop)
; Signed overflow is exactly the mismatch between the widened and truncated result.
(push) (assert admitted) (assert (distinct (not (fits addwide)) (and (= ((_ extract 63 63) x) ((_ extract 63 63) literal)) (distinct ((_ extract 63 63) x) ((_ extract 63 63) addbits))))) (check-sat) (pop)
(push) (assert admitted) (assert (distinct (not (fits subwide)) (and (distinct ((_ extract 63 63) x) ((_ extract 63 63) literal)) (distinct ((_ extract 63 63) x) ((_ extract 63 63) subbits))))) (check-sat) (pop)
; Negative literal addition cannot overflow toward positive infinity.
(push) (assert admitted) (assert (bvsgt addwide (wide max64))) (check-sat) (pop)
; Removing the pure-literal operand restriction admits runtime MIN negation overflow.
(push) (assert (= k min64)) (assert (distinct (wide literal) (bvneg (wide k)))) (check-sat) (pop)
; Removing checked addition or subtraction loses reachable faults.
(push) (assert admitted) (assert (= x min64)) (assert (= k #x0000000000000001)) (assert (not (fits addwide))) (check-sat) (pop)
(push) (assert admitted) (assert (= x max64)) (assert (= k #x0000000000000001)) (assert (not (fits subwide))) (check-sat) (pop)
; Successful zero literal path is reachable.
(push) (assert (= k zero)) (assert (fits addwide)) (assert (= addbits x)) (check-sat) (pop)
