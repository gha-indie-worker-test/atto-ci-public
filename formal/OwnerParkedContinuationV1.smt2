; Abstract serialized continuation-transfer contract; no implementation-refinement claim.
(set-logic QF_BV)
(declare-const generation (_ BitVec 32))
(declare-const wake (_ BitVec 32))
(declare-const presented (_ BitVec 32))
(declare-const current-carrier (_ BitVec 32))
(declare-const new-carrier (_ BitVec 32))
(declare-const other-carrier (_ BitVec 32))
(declare-const running Bool)
(declare-const parked Bool)
(declare-const cleaning Bool)
(declare-const lease Bool)
(declare-const cancelled Bool)
(declare-const retiring Bool)
(declare-const other-running Bool)
(declare-const cleanup-proof Bool)
(define-fun max32 () (_ BitVec 32) #xffffffff)
(define-fun park-ok () Bool (and running (not lease) (not cancelled) (not retiring) (distinct wake max32)))
(define-fun resume-ok () Bool (and parked (not cancelled) (not retiring) (= presented wake) (distinct wake #x00000000) (distinct generation max32) (distinct new-carrier #x00000000) (or (not other-running) (distinct new-carrier other-carrier))))
(define-fun next-generation () (_ BitVec 32) (bvadd generation #x00000001))
(define-fun next-wake () (_ BitVec 32) (bvadd wake #x00000001))
(define-fun cleanup-ok () Bool (and cleaning (= presented wake) cleanup-proof))
(define-fun retire-ok () Bool (and retiring (not running) (not parked) (not cleaning) (not lease)))
; 1: suspension cannot carry a live borrow.
(push)(assert park-ok)(assert lease)(check-sat)(pop)
; 2: wake identity cannot wrap.
(push)(assert park-ok)(assert (bvule next-wake wake))(check-sat)(pop)
; 3: resumed execution identity strictly advances.
(push)(assert resume-ok)(assert (bvule next-generation generation))(check-sat)(pop)
; 4: stale wake cannot consume parked authority.
(push)(assert resume-ok)(assert (distinct presented wake))(check-sat)(pop)
; 5: cancelled/retiring continuation cannot resume.
(push)(assert resume-ok)(assert (or cancelled retiring))(check-sat)(pop)
; 6: resumed turn cannot bind a carrier already in use.
(push)(assert resume-ok)(assert other-running)(assert (= new-carrier other-carrier))(check-sat)(pop)
; 7: old turn token cannot authenticate the new turn.
(push)(assert resume-ok)(assert (= generation next-generation))(check-sat)(pop)
; 8: cleanup cannot publish without witness.
(push)(assert cleanup-ok)(assert (not cleanup-proof))(check-sat)(pop)
; 9: parked/cleaning scopes prevent physical retirement.
(push)(assert retire-ok)(assert (or parked cleaning))(check-sat)(pop)
; 10: consumed wake cannot resume again after state changes to running.
(push)(assert resume-ok)(assert (not parked))(check-sat)(pop)
; Controls: valid park and valid resume are reachable.
(push)(assert park-ok)(check-sat)(pop)
(push)(assert resume-ok)(check-sat)(pop)
; Omitting generation exhaustion permits wrap.
(push)(assert parked)(assert (= generation max32))(assert (= next-generation #x00000000))(check-sat)(pop)
; Omitting cleanup/parked pin guard permits retirement with parked pin.
(push)(assert retiring)(assert parked)(assert (not running))(assert (not lease))(check-sat)(pop)
