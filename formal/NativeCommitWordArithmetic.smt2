; Exact guarded commit_through arithmetic, projected onto unsigned words.
; The caller supplies padding; aligned rounding is a separate premise.
; Does not establish OS success, pointer provenance or allocator refinement.
(set-logic QF_BV)
(set-option :timeout 10000)

; unsigned 32-bit size_t
(push)
(declare-const r32 (_ BitVec 32))
(declare-const b32 (_ BitVec 32))
(declare-const o32 (_ BitVec 32))
(declare-const e32 (_ BitVec 32))
(declare-const p32 (_ BitVec 32))
(define-fun sum32 () (_ BitVec 32) (bvadd e32 p32))
(define-fun clamp32 () (_ BitVec 32) (ite (bvugt p32 (bvsub r32 e32)) r32 sum32))
(define-fun target32 () (_ BitVec 32) (ite (bvugt clamp32 b32) b32 clamp32))
(assert (and (bvule o32 b32) (bvule b32 r32) (bvult o32 e32) (bvule e32 r32)))
; Guarded addition does not wrap.
(push)(assert (bvule p32 (bvsub r32 e32)))(assert (bvult sum32 e32))(check-sat)(pop)
; Clamp stays between end and reserve.
(push)(assert (or (bvult clamp32 e32) (bvugt clamp32 r32)))(check-sat)(pop)
; Budget admission is exactly end <= budget on this slow path.
(push)(assert (distinct (and (bvugt clamp32 b32) (bvugt e32 b32)) (bvugt e32 b32)))(check-sat)(pop)
; On success target covers requested end, remains within budget and reserve.
(push)(assert (bvule e32 b32))(assert (or (bvult target32 e32) (bvugt target32 b32) (bvugt target32 r32)))(check-sat)(pop)
; Subtraction for mprotect length cannot underflow and is nonzero.
(push)(assert (bvule e32 b32))(assert (or (bvule target32 o32) (= (bvsub target32 o32) (_ bv0 32))))(check-sat)(pop)
 ; 4096 byte alignment, assuming aligned old/reserve/budget and rounded sum.
(push)(assert (bvule e32 b32))
(assert (and (= ((_ extract 11 0) r32) (_ bv0 12)) (= ((_ extract 11 0) b32) (_ bv0 12)) (= ((_ extract 11 0) o32) (_ bv0 12)) (= ((_ extract 11 0) sum32) (_ bv0 12))))
(assert (or (distinct ((_ extract 11 0) target32) (_ bv0 12)) (distinct ((_ extract 11 0) (bvsub target32 o32)) (_ bv0 12))))(check-sat)(pop)
 ; 16384 byte alignment, assuming aligned old/reserve/budget and rounded sum.
(push)(assert (bvule e32 b32))
(assert (and (= ((_ extract 13 0) r32) (_ bv0 14)) (= ((_ extract 13 0) b32) (_ bv0 14)) (= ((_ extract 13 0) o32) (_ bv0 14)) (= ((_ extract 13 0) sum32) (_ bv0 14))))
(assert (or (distinct ((_ extract 13 0) target32) (_ bv0 14)) (distinct ((_ extract 13 0) (bvsub target32 o32)) (_ bv0 14))))(check-sat)(pop)
 ; 65536 byte alignment, assuming aligned old/reserve/budget and rounded sum.
(push)(assert (bvule e32 b32))
(assert (and (= ((_ extract 15 0) r32) (_ bv0 16)) (= ((_ extract 15 0) b32) (_ bv0 16)) (= ((_ extract 15 0) o32) (_ bv0 16)) (= ((_ extract 15 0) sum32) (_ bv0 16))))
(assert (or (distinct ((_ extract 15 0) target32) (_ bv0 16)) (distinct ((_ extract 15 0) (bvsub target32 o32)) (_ bv0 16))))(check-sat)(pop)
 ; Mutant: unconditional wrapping add can under-cover end.
(push)(assert (bvule e32 b32))(assert (bvult sum32 e32))(check-sat)(pop)
; Mutant: omit admission denial for an end beyond budget.
(push)(assert (bvugt e32 b32))(assert (bvult target32 e32))(check-sat)(pop)
(pop)

; unsigned 64-bit size_t
(push)
(declare-const r64 (_ BitVec 64))
(declare-const b64 (_ BitVec 64))
(declare-const o64 (_ BitVec 64))
(declare-const e64 (_ BitVec 64))
(declare-const p64 (_ BitVec 64))
(define-fun sum64 () (_ BitVec 64) (bvadd e64 p64))
(define-fun clamp64 () (_ BitVec 64) (ite (bvugt p64 (bvsub r64 e64)) r64 sum64))
(define-fun target64 () (_ BitVec 64) (ite (bvugt clamp64 b64) b64 clamp64))
(assert (and (bvule o64 b64) (bvule b64 r64) (bvult o64 e64) (bvule e64 r64)))
; Guarded addition does not wrap.
(push)(assert (bvule p64 (bvsub r64 e64)))(assert (bvult sum64 e64))(check-sat)(pop)
; Clamp stays between end and reserve.
(push)(assert (or (bvult clamp64 e64) (bvugt clamp64 r64)))(check-sat)(pop)
; Budget admission is exactly end <= budget on this slow path.
(push)(assert (distinct (and (bvugt clamp64 b64) (bvugt e64 b64)) (bvugt e64 b64)))(check-sat)(pop)
; On success target covers requested end, remains within budget and reserve.
(push)(assert (bvule e64 b64))(assert (or (bvult target64 e64) (bvugt target64 b64) (bvugt target64 r64)))(check-sat)(pop)
; Subtraction for mprotect length cannot underflow and is nonzero.
(push)(assert (bvule e64 b64))(assert (or (bvule target64 o64) (= (bvsub target64 o64) (_ bv0 64))))(check-sat)(pop)
 ; 4096 byte alignment, assuming aligned old/reserve/budget and rounded sum.
(push)(assert (bvule e64 b64))
(assert (and (= ((_ extract 11 0) r64) (_ bv0 12)) (= ((_ extract 11 0) b64) (_ bv0 12)) (= ((_ extract 11 0) o64) (_ bv0 12)) (= ((_ extract 11 0) sum64) (_ bv0 12))))
(assert (or (distinct ((_ extract 11 0) target64) (_ bv0 12)) (distinct ((_ extract 11 0) (bvsub target64 o64)) (_ bv0 12))))(check-sat)(pop)
 ; 16384 byte alignment, assuming aligned old/reserve/budget and rounded sum.
(push)(assert (bvule e64 b64))
(assert (and (= ((_ extract 13 0) r64) (_ bv0 14)) (= ((_ extract 13 0) b64) (_ bv0 14)) (= ((_ extract 13 0) o64) (_ bv0 14)) (= ((_ extract 13 0) sum64) (_ bv0 14))))
(assert (or (distinct ((_ extract 13 0) target64) (_ bv0 14)) (distinct ((_ extract 13 0) (bvsub target64 o64)) (_ bv0 14))))(check-sat)(pop)
 ; 65536 byte alignment, assuming aligned old/reserve/budget and rounded sum.
(push)(assert (bvule e64 b64))
(assert (and (= ((_ extract 15 0) r64) (_ bv0 16)) (= ((_ extract 15 0) b64) (_ bv0 16)) (= ((_ extract 15 0) o64) (_ bv0 16)) (= ((_ extract 15 0) sum64) (_ bv0 16))))
(assert (or (distinct ((_ extract 15 0) target64) (_ bv0 16)) (distinct ((_ extract 15 0) (bvsub target64 o64)) (_ bv0 16))))(check-sat)(pop)
 ; Mutant: unconditional wrapping add can under-cover end.
(push)(assert (bvule e64 b64))(assert (bvult sum64 e64))(check-sat)(pop)
; Mutant: omit admission denial for an end beyond budget.
(push)(assert (bvugt e64 b64))(assert (bvult target64 e64))(check-sat)(pop)
(pop)
