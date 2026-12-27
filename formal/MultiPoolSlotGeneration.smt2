; Full-width per-slot generation and retirement for the merged Rust/C++ ledgers.
; Serialized transition; receipt owner identity and index checked externally.
(set-logic QF_BV)
(declare-const g (_ BitVec 64))
(declare-const peer (_ BitVec 64))
(declare-const t (_ BitVec 64))
(declare-const live Bool)
(declare-const peerLive Bool)
(declare-const reserve Bool)
(declare-const sameOwner Bool)
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun last () (_ BitVec 64) #xffffffffffffffff)
(define-fun inv ((x (_ BitVec 64)) (a Bool)) Bool (and (distinct x zero) (=> a (distinct x last))))
(assert (and (inv g live) (inv peer peerLive)))
(define-fun admit () Bool (and reserve (not live) (distinct g last)))
(define-fun refund () Bool (and (not reserve) live sameOwner (= t g)))
(define-fun ng () (_ BitVec 64) (ite refund (bvadd g (_ bv1 64)) g))
(define-fun nl () Bool (or admit (and live (not refund))))
; 1 invariant: active generations never use the retired sentinel.
(push)(assert (not (inv ng nl)))(check-sat)(pop)
; 2 no wrap or decrease.
(push)(assert (bvult ng g))(check-sat)(pop)
; 3 valid refund invalidates its generation forever along monotone steps.
(push)(assert refund)(assert (not (bvugt ng t)))(check-sat)(pop)
; 4 stale/foreign receipt cannot consume live slot.
(push)(assert (or (not sameOwner) (bvult t g)))(assert refund)(check-sat)(pop)
; 5 retired slot cannot reactivate or advance.
(push)(assert (= g last))(assert (or admit refund nl (distinct ng g)))(check-sat)(pop)
; 6 an already older receipt cannot become current after a transition.
(push)(assert (bvult t g))(assert (not (bvult t ng)))(check-sat)(pop)
; 7 retirement does not forbid admission to a free independent peer.
(push)(assert (= g last))(assert (not peerLive))(assert (distinct peer last))(assert reserve)(assert (not admit))(check-sat)(pop)
; 8 last usable receipt retires on refund.
(push)(assert (= g #xfffffffffffffffe))(assert refund)(assert (= ng last))(assert (not nl))(check-sat)(pop)
; 9 mutant allowing retired generation to admit would violate invariant.
(push)(assert (= g last))(assert reserve)(assert (not live))(assert (not (inv g true)))(check-sat)(pop)
; 10 mutant ignoring generation would accept stale receipt.
(push)(assert live)(assert (not reserve))(assert sameOwner)(assert (bvult t g))(assert (not refund))(check-sat)(pop)
