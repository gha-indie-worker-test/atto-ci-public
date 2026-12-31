; MODEL_ONLY: unsigned size_t and nonnegative signed Java long credit arithmetic.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const bytes (_ BitVec 64))
(define-fun valid () Bool (bvule used cap))
(define-fun admit () Bool (bvule bytes (bvsub cap used)))
(define-fun refund () Bool (bvule bytes used))
(define-fun wideadd () (_ BitVec 65) (bvadd ((_ zero_extend 1) used) ((_ zero_extend 1) bytes)))
(define-fun sum () (_ BitVec 64) (bvadd used bytes))
(define-fun diff () (_ BitVec 64) (bvsub used bytes))
(assert valid)
; Native 64-bit: widened oracle, no wrap, correct free credits, refund.
(push)(assert admit)(assert (bvugt wideadd ((_ zero_extend 1) cap)))(check-sat)(pop)
(push)(assert admit)(assert (distinct ((_ zero_extend 1) sum) wideadd))(check-sat)(pop)
(push)(assert admit)(assert (distinct (bvsub cap sum) (bvsub (bvsub cap used) bytes)))(check-sat)(pop)
(push)(assert refund)(assert (bvugt diff used))(check-sat)(pop)
(push)(assert refund)(assert (distinct (bvadd diff bytes) used))(check-sat)(pop)
; Java long cap is nonnegative. Guarded additions and refunds stay nonnegative.
(push)(assert (bvsge cap #x0000000000000000))(assert admit)(assert (bvslt sum #x0000000000000000))(check-sat)(pop)
(push)(assert (bvsge cap #x0000000000000000))(assert refund)(assert (bvslt diff #x0000000000000000))(check-sat)(pop)
; Native 32-bit extent target: widened sum never crosses 32-bit capacity.
(push)(assert (bvule cap #x00000000ffffffff))(assert admit)(assert (bvugt wideadd #b00000000000000000000000000000000011111111111111111111111111111111))(check-sat)(pop)
; Witnesses: actual legal maxima and unsafe unchecked update.
(push)(assert (= cap #xffffffffffffffff))(assert admit)(assert (= sum cap))(assert (distinct bytes #x0000000000000000))(check-sat)(pop)
(push)(assert (= cap #x7fffffffffffffff))(assert admit)(assert (= sum cap))(assert (distinct bytes #x0000000000000000))(check-sat)(pop)
(push)(assert (= cap #x00000000ffffffff))(assert admit)(assert (= sum cap))(assert (distinct bytes #x0000000000000000))(check-sat)(pop)
(push)(assert (not admit))(assert (bvule sum cap))(assert (bvugt wideadd ((_ zero_extend 1) cap)))(check-sat)(pop)
(push)(assert (not refund))(assert (bvugt diff used))(check-sat)(pop)
