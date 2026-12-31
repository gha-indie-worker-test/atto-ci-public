; Single-slot abstract release authority. Raw offset is a view, not a handle.
; Mode: 0 free, 1 direct allocation, 2 handle-owned allocation.
; A slot epoch is nonzero when live, never wraps; exhausted slots retire.
; Linearized transitions only; not proof of physical concurrency or allocator code.
(set-logic QF_BV)
(declare-const mode (_ BitVec 2))
(declare-const epoch (_ BitVec 32))
(declare-const token-epoch (_ BitVec 32))
(declare-const same-domain Bool)
(declare-const same-slot Bool)
(declare-const pinned Bool)
(define-fun free-slot () Bool (= mode #b00))
(define-fun direct () Bool (= mode #b01))
(define-fun owned () Bool (= mode #b10))
(define-fun valid () Bool (and (bvule mode #b10) (or free-slot (distinct epoch #x00000000))))
(define-fun raw-free () Bool (and valid direct same-domain same-slot (not pinned)))
(define-fun handle-free () Bool (and valid owned same-domain same-slot (not pinned) (= token-epoch epoch)))
(define-fun allocate () Bool (and valid free-slot (not pinned) (distinct epoch #xffffffff)))
(define-fun next-epoch () (_ BitVec 32) (ite allocate (bvadd epoch #x00000001) epoch))
(define-fun after-release () (_ BitVec 2) (ite (or raw-free handle-free) #b00 mode))
; O1: raw free never releases handle-owned allocation.
(push 1)(assert owned)(assert raw-free)(check-sat)(pop 1)
; O2: handle free cannot release direct allocation.
(push 1)(assert direct)(assert handle-free)(check-sat)(pop 1)
; O3: stale or foreign handle cannot release a slot.
(push 1)(assert handle-free)(assert (or (not same-domain) (not same-slot) (distinct token-epoch epoch)))(check-sat)(pop 1)
; O4: release cannot free an allocation held by an active physical pin.
(push 1)(assert pinned)(assert (or raw-free handle-free))(check-sat)(pop 1)
; O5: denied release preserves allocation mode.
(push 1)(assert (not raw-free))(assert (not handle-free))(assert (distinct after-release mode))(check-sat)(pop 1)
; O6: a new generation is strictly newer, nonzero; no wrap.
(push 1)(assert allocate)(assert (or (bvule next-epoch epoch) (= next-epoch #x00000000)))(check-sat)(pop 1)
; O7: exhaustion prohibits reissue.
(push 1)(assert (= epoch #xffffffff))(assert allocate)(check-sat)(pop 1)
; O8: an old token no newer than the previous epoch cannot equal the reissued epoch.
(push 1)(assert allocate)(assert (bvule token-epoch epoch))(assert (= token-epoch next-epoch))(check-sat)(pop 1)
; P1/P2: legitimate direct and handle releases are possible.
(push 1)(assert raw-free)(check-sat)(pop 1)
(push 1)(assert handle-free)(check-sat)(pop 1)
; M1: omitted mode guard admits raw release of handle-owned allocation.
(push 1)(assert valid)(assert owned)(assert same-domain)(assert same-slot)(assert (not pinned))(check-sat)(pop 1)
; M2: omitted epoch guard admits stale release.
(push 1)(assert valid)(assert owned)(assert same-domain)(assert same-slot)(assert (not pinned))(assert (bvult token-epoch epoch))(check-sat)(pop 1)
; M3: omitted pin guard admits release while physically pinned.
(push 1)(assert valid)(assert owned)(assert same-domain)(assert same-slot)(assert pinned)(assert (= token-epoch epoch))(check-sat)(pop 1)
; M4: unchecked generation increment wraps at exhaustion.
(push 1)(assert (= epoch #xffffffff))(assert (= (bvadd epoch #x00000001) #x00000000))(check-sat)(pop 1)
