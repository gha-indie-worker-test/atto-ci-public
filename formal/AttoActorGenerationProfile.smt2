; Abstract 64-bit actor identity and ABI binding, atomic serialized transitions.
; No allocator, scheduler, authority implementation or guest execution refinement claim.
; Selected profile 00 = canonical Atto, 01 = legacy. 10/11 are invalid/mixed.
(set-logic QF_BV)
(declare-const g (_ BitVec 64))
(declare-const ready Bool)
(declare-const profile (_ BitVec 2))
(declare-const requested (_ BitVec 2))
(declare-const family (_ BitVec 2))
(declare-const token (_ BitVec 64))
(declare-const auth Bool)
(declare-const op (_ BitVec 2))
(define-fun maxId () (_ BitVec 64) #xffffffffffffffff)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun supported ((p (_ BitVec 2))) Bool (or (= p #b00) (= p #b01)))
(define-fun inv ((id (_ BitVec 64)) (r Bool) (p (_ BitVec 2))) Bool
  (and (supported p) (=> r (distinct id zero))))
(define-fun spawn () Bool
  (and (= op #b00) (not ready) auth (distinct g maxId)
       (supported requested) (= family requested)))
(define-fun deliver () Bool
  (and (= op #b01) ready auth (= token g)))
(define-fun close () Bool
  (and (= op #b10) ready auth (= token g)))
(define-fun g2 () (_ BitVec 64) (ite spawn (bvadd g one) g))
(define-fun ready2 () Bool (ite spawn true (ite close false ready)))
(define-fun profile2 () (_ BitVec 2) (ite spawn requested profile))
(define-fun canonicalDispatch () Bool (and deliver (= profile #b00)))
(define-fun legacyDispatch () Bool (and deliver (= profile #b01)))
; base and inductive invariant
(push)(assert (not (inv zero false #b00)))(check-sat)(pop)
(assert (inv g ready profile))
(push)(assert (not (inv g2 ready2 profile2)))(check-sat)(pop)
; checked mint is monotonic and cannot wrap
(push)(assert (bvult g2 g))(check-sat)(pop)
(push)(assert (and spawn (not (bvugt g2 g))))(check-sat)(pop)
; exhaustion blocks further mint
(push)(assert (and (= g maxId) spawn))(check-sat)(pop)
; stale and foreign authority cannot deliver or close
(push)(assert (and (distinct token g) (or deliver close)))(check-sat)(pop)
(push)(assert (and (not auth) (or spawn deliver close)))(check-sat)(pop)
; exact family admission and no mutation of the bound profile without a successful spawn
(push)(assert (and spawn (or (not (supported family)) (distinct family requested))))(check-sat)(pop)
(push)(assert (and (not spawn) (distinct profile2 profile)))(check-sat)(pop)
; dispatch selects exactly one bound family and never dispatches on a retired handle
(push)(assert (and deliver (= canonicalDispatch legacyDispatch)))(check-sat)(pop)
(push)(assert (and (not ready) deliver))(check-sat)(pop)
; positive reachability controls
(push)(assert (and spawn (= g (bvsub maxId one)) (= g2 maxId)))(check-sat)(pop)
(push)(assert canonicalDispatch)(check-sat)(pop)
(push)(assert legacyDispatch)(check-sat)(pop)
; mutation witnesses: unchecked increment, auto-fallback, omitted generation equality
(push)(assert (and (= g maxId) (= (bvadd g one) zero)))(check-sat)(pop)
(push)(assert (and (not ready) auth (= op #b00) (distinct g maxId)
  (= requested #b00) (= family #b01) (not spawn)))(check-sat)(pop)
(push)(assert (and ready auth (= op #b01) (bvult token g) (not deliver)))(check-sat)(pop)
