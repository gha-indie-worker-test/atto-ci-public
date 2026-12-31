; Exact bit-level decomposition of finite binary64 truncation within i64 range.
; The IEEE-754 interpretation is the premise: normal value magnitude M*2^(e-1075),
; subnormal magnitude frac*2^-1074. This proves unsigned significand identities;
; it is not an FP-engine or production-emitter refinement proof.
(set-logic QF_BV)
(declare-const e (_ BitVec 64))
(declare-const frac (_ BitVec 64))
(declare-const neg Bool)
(assert (bvule e (_ bv2047 64)))
(assert (bvult frac (_ bv4503599627370496 64)))
(define-fun m () (_ BitVec 64) (bvor frac (_ bv4503599627370496 64)))
(define-fun small () Bool (bvult e (_ bv1023 64)))
(define-fun fraction-range () Bool (and (bvuge e (_ bv1023 64)) (bvult e (_ bv1075 64))))
(define-fun integral-range () Bool (and (bvuge e (_ bv1075 64)) (bvule e (_ bv1085 64))))
(define-fun edge () Bool (and (= e (_ bv1086 64)) neg (= frac (_ bv0 64))))
(define-fun allowed () Bool (or small fraction-range integral-range edge))
(define-fun d () (_ BitVec 64) (bvsub (_ bv1075 64) e))
(define-fun t () (_ BitVec 64) (bvlshr m d))
(define-fun reconstructed () (_ BitVec 64) (bvshl t d))
(define-fun residual () (_ BitVec 64) (bvsub m reconstructed))
(define-fun k () (_ BitVec 64) (bvsub e (_ bv1075 64)))
(define-fun large-t () (_ BitVec 64) (bvshl m k))
; All subnormal or low-exponent finite values have magnitude < 1 (e<1023).
; For 0<e<1023, m<2^53 and denominator has at least 53 bits.
(push) (assert (and small (distinct e (_ bv0 64)) (distinct t (_ bv0 64)))) (check-sat) (pop)
; Fractional normal case: truncation fits precisely in <=52 bits.
(push) (assert (and fraction-range (bvuge t (_ bv4503599627370496 64)))) (check-sat) (pop)
; Reconstructed integral binary64 keeps the original leading significand bit.
(push) (assert (and fraction-range (or (bvult reconstructed (_ bv4503599627370496 64)) (bvuge reconstructed (_ bv9007199254740992 64))))) (check-sat) (pop)
; Decomposition has no underflow and residual is strictly below one integer unit.
(push) (assert (and fraction-range (or (bvugt reconstructed m) (bvuge residual (bvshl (_ bv1 64) d))))) (check-sat) (pop)
(push) (assert (and fraction-range (distinct (bvlshr reconstructed d) t))) (check-sat) (pop)
; Integral range: exact i64 magnitude below 2^63, no bits lost in round trip.
(push) (assert (and integral-range (bvuge large-t (_ bv9223372036854775808 64)))) (check-sat) (pop)
(push) (assert (and integral-range (distinct (bvlshr large-t k) m))) (check-sat) (pop)
; Only negative exact 2^63 lies on the additional accepted exponent edge.
(push) (assert (and edge (distinct (bvshl m k) (_ bv9223372036854775808 64)))) (check-sat) (pop)
; Exhaustion: no NaN/infinity exponent or positive 2^63 edge is admitted.
(push) (assert (and allowed (or (= e (_ bv2047 64)) (and (bvuge e (_ bv1086 64)) (not edge))))) (check-sat) (pop)
; Negative controls: omitting residual is unsound; allowing e=1086 with frac!=0 overflows the signed positive bound.
(push) (assert (and fraction-range (distinct residual (_ bv0 64)))) (check-sat) (pop)
(push) (assert (and (= e (_ bv1086 64)) (distinct frac (_ bv0 64)) (bvugt (bvshl m k) (_ bv9223372036854775808 64)))) (check-sat) (pop)
; Reachability: exact negative minimum is allowed; a fractional normal value is allowed.
(push) (assert edge) (check-sat) (pop)
(push) (assert (and fraction-range (distinct residual (_ bv0 64)))) (check-sat) (pop)
