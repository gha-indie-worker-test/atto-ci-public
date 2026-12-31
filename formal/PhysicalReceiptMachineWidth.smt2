; 64-bit unsigned ledger arithmetic, with widened 65-bit reference.
; One arbitrary pool projection, serialized debit/refund, valid initial bounds.
; FFM sizes are signed nonnegative longs; ledger-only charges need not be.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const charge (_ BitVec 64))
(declare-const stored (_ BitVec 64))
(declare-const selected Bool)
(define-fun z ((x (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) x))
(define-fun d () (_ BitVec 64) (ite selected charge #x0000000000000000))
(define-fun room () (_ BitVec 64) (bvsub cap used))
(define-fun admit () Bool (bvule d room))
(define-fun wide () (_ BitVec 65) (bvadd (z used) (z d)))
(define-fun debited () (_ BitVec 64) (ite admit (bvadd used d) used))
(assert (bvule used cap))
; 1: subtraction of the remaining room cannot underflow.
(push)(assert (distinct (z room) (bvsub (z cap) (z used))))(check-sat)(pop)
; 2-3: exact equivalence of machine guard and widened capacity check.
(push)(assert admit)(assert (bvugt wide (z cap)))(check-sat)(pop)
(push)(assert (not admit))(assert (bvule wide (z cap)))(check-sat)(pop)
; 4-5: accepted debit is exact and no accepted or denied debit exceeds cap.
(push)(assert admit)(assert (distinct (z debited) wide))(check-sat)(pop)
(push)(assert (bvugt debited cap))(check-sat)(pop)
; 6: unselected pool stutters even if request bits are arbitrary.
(push)(assert (not selected))(assert (distinct debited used))(check-sat)(pop)
; 7-8: authentic stored charge fits used; refund is exact and bounded.
(push)(assert (bvule stored used))(assert (distinct (z (bvsub used stored)) (bvsub (z used) (z stored))))(check-sat)(pop)
(push)(assert (bvule stored used))(assert (bvugt (bvsub used stored) cap))(check-sat)(pop)
; 9: FFM nonnegative signed size equals its unsigned value below 2^63.
(push)(assert (bvsge charge #x0000000000000000))(assert (bvugt charge #x7fffffffffffffff))(check-sat)(pop)
; Positive controls: full unsigned debit, largest signed FFM allocation.
(push)(assert selected)(assert (= cap #xffffffffffffffff))(assert (= used #x0000000000000000))(assert (= charge cap))(assert admit)(check-sat)(pop)
(push)(assert selected)(assert (= charge #x7fffffffffffffff))(assert (bvsge charge #x0000000000000000))(assert admit)(check-sat)(pop)
; Defective controls: add-then-compare wraps; signed comparison accepts oversized unsigned charge;
; unchecked refund underflows.
(push)(assert selected)(assert (bvugt wide (z cap)))(assert (bvule (bvadd used d) cap))(check-sat)(pop)
(push)(assert selected)(assert (bvsgt room d))(assert (not admit))(check-sat)(pop)
(push)(assert (bvugt stored used))(assert (bvugt (bvsub used stored) used))(check-sat)(pop)
