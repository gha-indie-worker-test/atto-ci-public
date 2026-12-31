; Abstract serialized execution-credit broker, not a concurrent implementation.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const control Bool)
(declare-const pending Bool)
(declare-const live Bool)
(declare-const authentic Bool)
(declare-const quiescent Bool)
(define-fun one () (_ BitVec 64) (_ bv1 64))
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun inv () Bool (and (bvugt cap zero) (bvule used cap) (=> live (bvugt used zero))))
(define-fun reserve () Bool (and pending (not control) (= (bvsub cap used) one)))
(define-fun acquire () Bool (and inv (not live) (bvult used cap) (not reserve)))
(define-fun release () Bool (and inv live authentic quiescent))
(define-fun acquired () (_ BitVec 64) (ite acquire (bvadd used one) used))
(define-fun released () (_ BitVec 64) (ite release (bvsub used one) used))
; No overflow or over-admission.
(push)(assert (and acquire (or (bvule acquired used) (bvugt acquired cap))))(check-sat)(pop)
; No underflow on authorized retirement.
(push)(assert (and release (or (bvuge released used) (bvugt released cap))))(check-sat)(pop)
; Denial is a stuttering accounting transition.
(push)(assert (and inv (not acquire) (distinct acquired used)))(check-sat)(pop)
(push)(assert (and inv (not release) (distinct released used)))(check-sat)(pop)
; Stale or unquiesced receipts cannot decrement the ledger.
(push)(assert (and inv (or (not authentic) (not quiescent)) (distinct released used)))(check-sat)(pop)
; The last available credit is reserved for pending CONTROL.
(push)(assert (and acquire reserve))(check-sat)(pop)
; A free CONTROL lane can acquire the last credit even at cap=1.
(push)(assert (and inv control pending (not live) (= (bvsub cap used) one) (not acquire)))(check-sat)(pop)
; Negative controls: unsafe add at full-width maximum, premature release, reserve bypass.
(push)(assert (and inv (= used cap) (= cap #xffffffffffffffff) (bvult (bvadd used one) used)))(check-sat)(pop)
(push)(assert (and inv live authentic (not quiescent) (distinct (bvsub used one) used)))(check-sat)(pop)
(push)(assert (and inv (not live) reserve (bvult used cap)))(check-sat)(pop)
