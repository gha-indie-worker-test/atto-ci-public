; Single-slot induction for arbitrary unsigned 64-bit generations.
; Serialized transitions only; owner authenticity and physical return are inputs.
(set-logic QF_BV)
(declare-const g (_ BitVec 64))
(declare-const p (_ BitVec 3))
(declare-const ticket (_ BitVec 64))
(define-fun z () (_ BitVec 64) #x0000000000000000)
(define-fun m () (_ BitVec 64) #xffffffffffffffff)
(define-fun next () (_ BitVec 64) (bvadd g #x0000000000000001))
; phases: free=0, reserved=1, ready=2, active=3, exhausted=4
(define-fun inv ((G (_ BitVec 64)) (P (_ BitVec 3))) Bool
 (or (and (= P #b000) (bvult G m))
     (and (or (= P #b001) (= P #b010) (= P #b011)) (bvugt G z))
     (and (= P #b100) (= G m))))
(define-fun release-phase ((G (_ BitVec 64))) (_ BitVec 3)
 (ite (= G m) #b100 #b000))
; Initialization.
(push)(assert (not (inv z #b000)))(check-sat)(pop)
(assert (inv g p))
; Reserve, publish, dispatch, cancel and finish preserve the phase invariant.
(push)(assert (= p #b000))(assert (not (inv next #b001)))(check-sat)(pop)
(push)(assert (= p #b001))(assert (not (inv g #b010)))(check-sat)(pop)
(push)(assert (= p #b010))(assert (not (inv g #b011)))(check-sat)(pop)
(push)(assert (= p #b001))(assert (not (inv g (release-phase g))))(check-sat)(pop)
(push)(assert (= p #b011))(assert (not (inv g (release-phase g))))(check-sat)(pop)
; Any previously issued ticket has generation <= current, and cannot match after reuse.
(push)(assert (= p #b000))(assert (bvule ticket g))(assert (= ticket next))(check-sat)(pop)
; A stale ticket cannot satisfy the exact-generation settlement guard.
(push)(assert (= p #b001))(assert (bvult ticket g))(assert (= ticket g))(check-sat)(pop)
; Terminal generation cannot be reinserted into the free phase.
(push)(assert (= g m))(assert (= (release-phase g) #b000))(check-sat)(pop)
; Negative controls: unchanged generation on reserve; stale guard <=; terminal slot returned.
(push)(assert (= p #b000))(assert (bvugt g z))(assert (= ticket g))(check-sat)(pop)
(push)(assert (= p #b001))(assert (bvult ticket g))(assert (bvule ticket g))(check-sat)(pop)
(push)(assert (= p #b011))(assert (= g m))(assert (not (inv g #b000)))(check-sat)(pop)
