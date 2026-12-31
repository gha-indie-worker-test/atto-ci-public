(set-logic QF_BV)
(declare-const old (_ BitVec 64))
(declare-const b (_ BitVec 8))
(declare-const w (_ BitVec 32))
(define-fun x86low8 () (_ BitVec 64) (concat ((_ extract 63 8) old) b))
(define-fun zext8 () (_ BitVec 64) ((_ zero_extend 56) b))
(define-fun zext32 () (_ BitVec 64) ((_ zero_extend 32) w))
; Partial byte write preserves upper bits but cannot canonicalize full GPR.
(push)(assert (distinct ((_ extract 63 8) x86low8) ((_ extract 63 8) old)))(check-sat)(pop)
(push)(assert (distinct ((_ extract 7 0) zext8) b))(check-sat)(pop)
(push)(assert (distinct ((_ extract 63 8) zext8) (_ bv0 56)))(check-sat)(pop)
; x86 32-bit and AArch64 W writes zero the upper 32 bits.
(push)(assert (distinct ((_ extract 31 0) zext32) w))(check-sat)(pop)
(push)(assert (distinct ((_ extract 63 32) zext32) (_ bv0 32)))(check-sat)(pop)
; Canonical Boolean input gives a canonical full-root payload.
(push)(assert (or (= b #x00) (= b #x01)))(assert (not (or (= zext8 (_ bv0 64)) (= zext8 (_ bv1 64)))))(check-sat)(pop)
; Negative controls: byte overwrite does not clear stale high bits; 32-bit write destroys high bits.
(push)(assert (= b #x01))(assert (distinct x86low8 zext8))(check-sat)(pop)
(push)(assert (distinct ((_ extract 63 32) old) (_ bv0 32)))(assert (distinct ((_ extract 63 32) old) ((_ extract 63 32) zext32)))(check-sat)(pop)
