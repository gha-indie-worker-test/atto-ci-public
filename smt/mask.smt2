; Speculative confinement of masked guest accesses. Every check-sat must report unsat.
; The bounds branch is deliberately NOT assumed: a mispredicted branch executes the access anyway.
(set-logic QF_BV)

; 1. v3 lowering: offset & 255, four-byte access, 260-byte physical region.
(push 1)
(declare-const o (_ BitVec 32))
(define-fun masked () (_ BitVec 64) ((_ zero_extend 32) (bvand o (_ bv255 32))))
(assert (or
  ; the access leaves the physical region
  (bvugt (bvadd masked (_ bv4 64)) (_ bv260 64))
  ; or the mask changes an address that passes the architectural check
  (and (bvule o (_ bv252 32)) (distinct masked ((_ zero_extend 32) o)))))
(check-sat)
(pop 1)

; 2. Proposed v4 lowering: base + (zext(offset) & (size-1)) + displacement, for any power-of-two
; size up to 2^32, displacement below 4096 and width 1 to 16, with a 64 KiB inaccessible guard.
(push 1)
(declare-const o (_ BitVec 32))
(declare-const c (_ BitVec 64))
(declare-const w (_ BitVec 64))
(declare-const size (_ BitVec 64))
(declare-const limit (_ BitVec 64))
(declare-const base (_ BitVec 64))
(define-fun wide () (_ BitVec 64) ((_ zero_extend 32) o))
(define-fun masked () (_ BitVec 64) (bvand wide (bvsub size (_ bv1 64))))
(define-fun start () (_ BitVec 64) (bvadd base masked c))
(define-fun end () (_ BitVec 64) (bvadd start w))
; trusted host facts: size is a power of two, limit fits, the reservation does not wrap
(assert (and (bvuge size (_ bv65536 64)) (bvule size (_ bv4294967296 64))))
(assert (= (bvand size (bvsub size (_ bv1 64))) (_ bv0 64)))
(assert (bvule limit size))
(assert (bvult base (_ bv140737488355328 64)))
; validated static facts
(assert (bvult c (_ bv4096 64)))
(assert (and (bvuge w (_ bv1 64)) (bvule w (_ bv16 64))))
(assert (or
  (bvult start base)
  (bvugt end (bvadd base size (_ bv65536 64)))
  ; masking must be the identity whenever the architectural check passes
  (and (bvule (bvadd wide c w) limit) (distinct masked wide))))
(check-sat)
(pop 1)

; 3. Implemented v4 lowering: offset & (size-1), four-byte access, power-of-two size from 2^8 to
; 2^20, followed by 16 padding bytes.
(push 1)
(declare-const o (_ BitVec 32))
(declare-const size (_ BitVec 32))
(define-fun masked () (_ BitVec 32) (bvand o (bvsub size (_ bv1 32))))
(assert (and (bvuge size (_ bv256 32)) (bvule size (_ bv1048576 32))))
(assert (= (bvand size (bvsub size (_ bv1 32))) (_ bv0 32)))
(assert (or
  (bvugt (bvadd masked (_ bv4 32)) (bvadd size (_ bv16 32)))
  (and (bvule o (bvsub size (_ bv4 32))) (distinct masked o))))
(check-sat)
(pop 1)

; 4. v4 actor slots: 16 eight-byte references in 128 bytes of instance memory.
(push 1)
(declare-const s (_ BitVec 32))
(define-fun at () (_ BitVec 64) (bvshl ((_ zero_extend 32) (bvand s (_ bv15 32))) (_ bv3 64)))
(assert (or
  (bvugt (bvadd at (_ bv8 64)) (_ bv128 64))
  (and (bvult s (_ bv16 32)) (distinct at (bvmul ((_ zero_extend 32) s) (_ bv8 64))))))
(check-sat)
(pop 1)
