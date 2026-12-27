; QF_BV arithmetic model of the Rust/Wasm task bitmap (Rust #1214).
; Not a proof of emitted Wasm, concurrent writes or hostile host memory.
(set-logic QF_BV)
(declare-const p (_ BitVec 32))
(declare-const q (_ BitVec 32))
(declare-const h (_ BitVec 32))
(declare-const n (_ BitVec 32))
(declare-const byte (_ BitVec 32))
(define-fun cap () (_ BitVec 32) #x000fc000)
(define-fun mem () (_ BitVec 32) #x00100000)
(define-fun frame () (_ BitVec 32) #x00000228)
(define-fun valid ((x (_ BitVec 32))) Bool
  (and (bvuge x #x00000008) (bvule x (bvsub cap frame))
       (= (bvand x #x00000007) #x00000000)))
(define-fun addr ((x (_ BitVec 32))) (_ BitVec 32)
  (bvadd cap (bvlshr x #x00000006)))
(define-fun mask ((x (_ BitVec 32))) (_ BitVec 32)
  (bvshl #x00000001 (bvand (bvlshr x #x00000003) #x00000007)))
(define-fun mark ((b (_ BitVec 32)) (x (_ BitVec 32))) (_ BitVec 32)
  (bvor b (mask x)))
(define-fun admit ((start (_ BitVec 32)) (size (_ BitVec 32))) Bool
  (and (bvule start cap) (bvule size (bvsub cap start))))
; Every admitted start addresses a byte in the reserved tail.
(push) (assert (valid p))
(assert (or (bvult (addr p) cap) (bvuge (addr p) mem))) (check-sat) (pop)
; Every mask is a nonzero single bit in an unsigned byte.
(push) (assert (valid p))
(assert (or (= (mask p) #x00000000) (bvugt (mask p) #x00000080)
  (distinct (bvand (mask p) (bvsub (mask p) #x00000001)) #x00000000))) (check-sat) (pop)
; Distinct aligned starts cannot share both a byte address and a bit.
(push) (assert (and (valid p) (valid q) (distinct p q)))
(assert (and (= (addr p) (addr q)) (= (mask p) (mask q)))) (check-sat) (pop)
; Different starts in the same byte have disjoint masks.
(push) (assert (and (valid p) (valid q) (distinct p q) (= (addr p) (addr q))))
(assert (distinct (bvand (mask p) (mask q)) #x00000000)) (check-sat) (pop)
; Marking an allocation preserves other membership bits in the same byte.
(push) (assert (and (valid p) (valid q) (distinct p q) (= (addr p) (addr q))
  (bvule byte #x000000ff)))
(assert (distinct (bvand (mark byte p) (mask q)) (bvand byte (mask q)))) (check-sat) (pop)
; Marking the current allocation sets precisely its membership bit.
(push) (assert (and (valid p) (bvule byte #x000000ff)))
(assert (or (distinct (bvand (mark byte p) (mask p)) (mask p))
  (bvugt (mark byte p) #x000000ff))) (check-sat) (pop)
; Remaining-capacity guard precludes wraparound or bitmap overlap.
(push) (assert (admit h n))
(assert (or (bvult (bvadd h n) h) (bvugt (bvadd h n) cap))) (check-sat) (pop)
; Every admitted frame lies completely below the bitmap.
(push) (assert (valid p))
(assert (or (bvugt (bvadd p frame) cap) (bvult (bvadd p frame) p))) (check-sat) (pop)
; Controls: byte-only alias, missing alignment alias, old heap cap overlap.
(push) (assert (and (valid p) (valid q) (distinct p q) (= (addr p) (addr q)))) (check-sat) (pop)
(push) (assert (and (valid p) (= q (bvadd p #x00000001))
 (= (addr p) (addr q)) (= (mask p) (mask q)))) (check-sat) (pop)
(push) (assert (= h cap)) (assert (= n #x00000008))
(assert (and (bvule h mem) (bvule n (bvsub mem h)) (bvugt (bvadd h n) cap))) (check-sat) (pop)
