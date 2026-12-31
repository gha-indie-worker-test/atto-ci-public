; HOST_MODEL_ONLY: failed atomic observation in a versioned two-party handshake.
; Abstract coherence, reverse acknowledgement, and release/acquire visibility
; are premises. This is not an exhaustive C++ memory-model or hardware proof.
(set-logic QF_BV)
(declare-const selected (_ BitVec 64))
(declare-const observed (_ BitVec 64))
(declare-const ack (_ BitVec 64))
(declare-const acquired Bool)
(declare-const visible Bool)
(define-fun ZERO () (_ BitVec 64) #x0000000000000000)
(define-fun ONE () (_ BitVec 64) #x0000000000000001)
(define-fun MAX () (_ BitVec 64) #x7fffffffffffffff)
(define-fun MIN () (_ BitVec 64) #x8000000000000000)
(define-fun positive ((v (_ BitVec 64))) Bool (bvsgt v ZERO))
(define-fun coherent () Bool (bvsge observed selected))
(define-fun fenced () Bool (bvsle observed (bvadd ack ONE)))
(define-fun add-wide () (_ BitVec 65) (bvadd ((_ sign_extend 1) observed) ((_ sign_extend 1) MAX)))
(define-fun sub-wide () (_ BitVec 65) (bvsub ((_ sign_extend 1) observed) ((_ sign_extend 1) MIN)))
(define-fun fits ((v (_ BitVec 65))) Bool (= v ((_ sign_extend 1) ((_ extract 63 0) v))))
(assert (positive selected))
(assert (= ack (bvsub selected ONE)))
(assert (positive observed))
; Same version is selected by the failed atomic observation.
(push)(assert coherent)(assert fenced)(assert (distinct observed selected))(check-sat)(pop)
; Every positive observed version causes checked add MAX to overflow.
(push)(assert coherent)(assert fenced)(assert (fits add-wide))(check-sat)(pop)
; Every positive observed version causes checked subtract MIN to overflow.
(push)(assert coherent)(assert fenced)(assert (fits sub-wide))(check-sat)(pop)
; CAS against -1 cannot match any positive publication.
(push)(assert (= observed #xffffffffffffffff))(check-sat)(pop)
; Under the abstract release/acquire premise, data must be visible.
(push)(assert coherent)(assert fenced)(assert acquired)
(assert (=> (and (= observed selected) acquired) visible))
(assert (not visible))(check-sat)(pop)
; Reachability: all constraints hold even at the final signed counter value.
(push)(assert (= selected MAX))(assert coherent)(assert fenced)(assert acquired)(assert visible)(check-sat)(pop)
; Controls: drop coherence, drop reverse fence, or drop acquire visibility.
(push)(assert fenced)(assert (bvslt observed selected))(check-sat)(pop)
(push)(assert coherent)(assert (bvsgt observed selected))(check-sat)(pop)
(push)(assert coherent)(assert fenced)(assert (not acquired))
(assert (=> (and (= observed selected) acquired) visible))(assert (not visible))(check-sat)(pop)
; Controls: truncation of either overflowing 65-bit result loses information.
(push)(assert coherent)(assert fenced)(assert (not (fits add-wide)))(check-sat)(pop)
(push)(assert coherent)(assert fenced)(assert (not (fits sub-wide)))(check-sat)(pop)
