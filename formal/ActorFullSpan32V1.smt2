; Byte-addressed actor region: u32 starts, widened exclusive endpoints.
; This profile permits capacity 2^32, not just UINT32_MAX.
(set-logic QF_BV)
(set-option :timeout 5000)
(declare-const base (_ BitVec 32))
(declare-const size (_ BitVec 32))
(declare-const off (_ BitVec 32))
(declare-const width (_ BitVec 32))
(declare-const cap (_ BitVec 33))
(define-fun z ((x (_ BitVec 32))) (_ BitVec 33) ((_ zero_extend 1) x))
(define-fun limit () (_ BitVec 33) #b100000000000000000000000000000000)
(define-fun ae () (_ BitVec 33) (bvadd (z base) (z size)))
(define-fun re () (_ BitVec 33) (bvadd (z off) (z width)))
(define-fun admitted () Bool (and (bvule cap limit) (distinct base #x00000000) (distinct size #x00000000) (distinct width #x00000000) (bvuge off base) (bvule ae cap) (bvule re ae)))
; Universal safety: no access beyond region, and nonempty start strictly before end.
(push) (assert admitted) (assert (bvugt re cap)) (check-sat) (pop)
(push) (assert admitted) (assert (bvuge (z off) cap)) (check-sat) (pop)
(push) (assert admitted) (assert (bvule re (z off))) (check-sat) (pop)
(push) (assert admitted) (assert (bvugt ae limit)) (check-sat) (pop)
; A valid exclusive endpoint equal to 2^32 must not be representable as u32.
(push) (assert (= re limit)) (assert (= (z ((_ extract 31 0) re)) re)) (check-sat) (pop)
; Widened subtraction of a legal start gives the exact available span.
(push) (assert admitted) (assert (bvugt (z width) (bvsub cap (z off)))) (check-sat) (pop)
; Positive control: last byte of full region is accessible.
(push) (assert (= cap limit)) (assert (= base #xffffffff)) (assert (= size #x00000001)) (assert (= off base)) (assert (= width size)) (assert admitted) (check-sat) (pop)
; Negative controls: a truncated endpoint wraps; a last-byte access of two bytes is invalid.
(push) (assert (= cap limit)) (assert (= base #xffffffff)) (assert (= size #x00000001)) (assert (= off base)) (assert (= width size)) (assert admitted) (assert (= ((_ extract 31 0) re) #x00000000)) (check-sat) (pop)
(push) (assert (= cap limit)) (assert (= base #xffffffff)) (assert (= size #x00000001)) (assert (= off base)) (assert (= width #x00000002)) (assert (not admitted)) (assert (bvugt re cap)) (check-sat) (pop)
; Mutant using wrapping endpoints admits an access beyond the allocation and capacity.
(push) (assert (= cap limit)) (assert (= base #xfffffffe)) (assert (= size #x00000002)) (assert (= off #xffffffff)) (assert (= width #x00000002)) (assert (bvule (bvadd off width) #xffffffff)) (assert (bvugt re cap)) (check-sat) (pop)
