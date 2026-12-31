; Native host-backed Array: machine-width relative address projection.
; Pins in workflow identify actual LLVM, Forge and Cranelift emitter sources.
; Trusted caller owns aligned 248-byte object with nonwrapping address extent.
; This is not an instruction-level proof or pointer provenance proof.
(set-logic QF_BV)
(declare-const root (_ BitVec 64))
(declare-const extent (_ BitVec 64))
(declare-const cap (_ BitVec 64))
(declare-const len (_ BitVec 64))
(declare-const base (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const budget (_ BitVec 32))
(declare-const index (_ BitVec 64))
(declare-const j (_ BitVec 64))
(declare-const off (_ BitVec 64))
(define-fun cap-ok ((c (_ BitVec 64))) Bool
 (or (= c (_ bv1 64)) (= c (_ bv2 64)) (= c (_ bv4 64)) (= c (_ bv8 64)) (= c (_ bv16 64))))
(define-fun accepted () Bool
 (and (distinct root (_ bv0 64)) (= (bvand root (_ bv7 64)) (_ bv0 64))
      (= extent (_ bv248 64)) (bvsge budget (_ bv8 32)) (bvsle budget (_ bv248 32))))
(define-fun physical () Bool (bvule root (bvsub (_ bv18446744073709551615 64) (_ bv247 64))))
(define-fun inv ((c (_ BitVec 64)) (l (_ BitVec 64)) (b (_ BitVec 64)) (u (_ BitVec 64))) Bool
 (and (cap-ok c) (bvule l c) (= b (bvsub c (_ bv1 64)))
      (= u (bvsub (bvshl c (_ bv1 64)) (_ bv1 64)))
      (bvule (bvshl u (_ bv3 64)) ((_ zero_extend 32) budget))))
(assert (and (inv cap len base used) (bvule off (_ bv7 64))))
(define-fun next () (_ BitVec 64) (bvshl cap (_ bv1 64)))
(define-fun end () (_ BitVec 64) (bvadd used next))
(define-fun grow () Bool
 (and accepted (= len cap) (distinct cap (_ bv16 64))
      (bvule end (_ bv31 64)) (bvule (bvshl end (_ bv3 64)) ((_ zero_extend 32) budget))))
(define-fun append () Bool (and accepted (or (bvult len cap) grow)))
(define-fun nc () (_ BitVec 64) (ite grow next cap))
(define-fun nl () (_ BitVec 64) (ite append (bvadd len (_ bv1 64)) len))
(define-fun nb () (_ BitVec 64) (ite grow used base))
(define-fun nu () (_ BitVec 64) (ite grow end used))
(define-fun valid () Bool (and accepted (bvsge index (_ bv0 64)) (bvslt index len)))
(define-fun narrow () (_ BitVec 64) ((_ zero_extend 32) ((_ extract 31 0) index)))
(define-fun read-off () (_ BitVec 64) (bvadd (bvshl (bvadd base index) (_ bv3 64)) off))
(define-fun write-off () (_ BitVec 64) (bvadd (bvshl (bvadd nb len) (_ bv3 64)) off))
(define-fun from () (_ BitVec 64) (bvadd (bvshl (bvadd base j) (_ bv3 64)) off))
(define-fun to () (_ BitVec 64) (bvadd (bvshl (bvadd used j) (_ bv3 64)) off))
(define-fun in-extent ((o (_ BitVec 64))) Bool
 (and (bvult o extent) (bvuge (bvadd root o) root)))
; inductive preservation
(push)
(assert (and accepted (not (inv nc nl nb nu))))
(check-sat)
(pop)
; guard denies null/misaligned/wrong-size/invalid-budget
(push)
(assert (and accepted (or (= root (_ bv0 64)) (distinct (bvand root (_ bv7 64)) (_ bv0 64)) (distinct extent (_ bv248 64)) (bvslt budget (_ bv8 32)) (bvsgt budget (_ bv248 32)))))
(check-sat)
(pop)
; checked full-width narrowing preserves index
(push)
(assert (and valid (distinct narrow index)))
(check-sat)
(pop)
; read byte fits object
(push)
(assert (and physical valid (not (in-extent read-off))))
(check-sat)
(pop)
; append byte fits object
(push)
(assert (and physical append (not (in-extent write-off))))
(check-sat)
(pop)
; copy source and destination fit object
(push)
(assert (and physical grow (bvult j cap) (or (not (in-extent from)) (not (in-extent to)))))
(check-sat)
(pop)
; old copy source precedes destination
(push)
(assert (and grow (bvult j cap) (bvuge from (bvshl used (_ bv3 64)))))
(check-sat)
(pop)
; destination cannot overlap any old live byte
(push)
(assert (and grow (bvult j cap) (bvult to (bvshl used (_ bv3 64)))))
(check-sat)
(pop)
; i32 cell arithmetic agrees with i64
(push)
(assert (and accepted (or (distinct ((_ zero_extend 32) ((_ extract 31 0) end)) end) (distinct ((_ zero_extend 32) ((_ extract 31 0) (bvshl end (_ bv3 64)))) (bvshl end (_ bv3 64))))))
(check-sat)
(pop)
; growth never wraps capacity
(push)
(assert (and grow (or (bvule next cap) (bvule end used))))
(check-sat)
(pop)
; denial leaves state unchanged
(push)
(assert (and (not append) (or (distinct nc cap) (distinct nl len) (distinct nb base) (distinct nu used))))
(check-sat)
(pop)
; admitted extent supports final scrub
(push)
(assert (and accepted physical (not (in-extent (_ bv247 64)))))
(check-sat)
(pop)
; possible largest admitted growth
(push)
(assert (and accepted physical grow (= cap (_ bv8 64)) (= end (_ bv31 64))))
(check-sat)
(pop)
; possible largest append
(push)
(assert (and accepted physical append (= cap (_ bv16 64)) (= len (_ bv15 64)) (= write-off (_ bv247 64))))
(check-sat)
(pop)
; possible full-width invalid index
(push)
(assert (and accepted (= index (_ bv4294967296 64)) (not valid)))
(check-sat)
(pop)
; possible physical address high boundary
(push)
(assert (and accepted physical (= root (_ bv18446744073709551368 64)) (in-extent (_ bv247 64))))
(check-sat)
(pop)
; possible budget denial
(push)
(assert (and accepted (= cap (_ bv8 64)) (= len cap) (= budget (_ bv247 32)) (not append)))
(check-sat)
(pop)
