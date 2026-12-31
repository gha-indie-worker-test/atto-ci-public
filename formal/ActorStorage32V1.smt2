; Candidate storage arithmetic: unsigned byte region, not a portable Ref32 wire ABI.
(set-logic QF_BV)
(set-option :timeout 1500)
(declare-const cap (_ BitVec 32))
(declare-const off (_ BitVec 32))
(declare-const len (_ BitVec 32))
(declare-const delta (_ BitVec 32))
(declare-const width (_ BitVec 32))
(define-fun z ((v (_ BitVec 32))) (_ BitVec 64) ((_ zero_extend 32) v))
(define-fun fits ((o (_ BitVec 32)) (n (_ BitVec 32)) (c (_ BitVec 32))) Bool
  (and (bvule o c) (bvule n (bvsub c o))))
; 1: subtraction guard establishes exact no-wrap extent.
(push) (assert (fits off len cap))
(assert (bvugt (bvadd (z off) (z len)) (z cap))) (check-sat) (pop)
; 3: narrowing a valid field start to 32 bits preserves its exact offset.
(push) (assert (fits off len cap)) (assert (fits delta width len))
(assert (distinct (z (bvadd off delta)) (bvadd (z off) (z delta)))) (check-sat) (pop)
; 5: independent aligned object and field offsets preserve 8-byte alignment.
(push) (assert (= (bvand off #x00000007) #x00000000)) (assert (= (bvand delta #x00000007) #x00000000))
(assert (distinct (bvand (bvadd off delta) #x00000007) #x00000000)) (check-sat) (pop)
; Separate offset8_plus_one representation: 32-bit word, widened byte start.
(declare-const word (_ BitVec 32))
(define-fun decode8 ((w (_ BitVec 32))) (_ BitVec 64) (bvshl (bvsub (z w) #x0000000000000001) #x0000000000000003))
; 6: nonzero encoded words round-trip with widened arithmetic.
(push) (assert (distinct word #x00000000))
(assert (distinct (bvadd (bvlshr (decode8 word) #x0000000000000003) #x0000000000000001) (z word))) (check-sat) (pop)
; 7: decoded starts have the precise representable upper bound.
(push) (assert (distinct word #x00000000))
(assert (bvugt (decode8 word) #x00000007fffffff0)) (check-sat) (pop)
; 8: decoded start within a byte-u32 cap plus extent guard cannot exceed cap.
(push) (assert (distinct word #x00000000)) (assert (bvule (decode8 word) (z cap)))
(assert (bvule (z width) (bvsub (z cap) (decode8 word))))
(assert (bvugt (bvadd (decode8 word) (z width)) (z cap))) (check-sat) (pop)
; 9: mutant wrapping addition admits an out-of-region access.
(push) (assert (= off #xfffffff8)) (assert (= len #x00000010)) (assert (= cap #xffffffff))
(assert (bvule (bvadd off len) cap)) (assert (bvugt (bvadd (z off) (z len)) (z cap))) (check-sat) (pop)
; 10: mutant checking actor extent but not allocation extent admits neighbor access.
(push) (assert (= cap #x00000040)) (assert (= off #x00000008)) (assert (= len #x00000008))
(assert (= delta #x00000008)) (assert (= width #x00000008))
(assert (fits off len cap)) (assert (fits (bvadd off delta) width cap)) (assert (not (fits delta width len))) (check-sat) (pop)
; 11: mutant truncating scaled offset aliases a different byte address.
(push) (assert (= word #x20000001))
(assert (distinct (z ((_ extract 31 0) (decode8 word))) (decode8 word))) (check-sat) (pop)
; 12: mutant omitting field alignment admits a misaligned access.
(push) (assert (= cap #x00000040)) (assert (= off #x00000008)) (assert (= len #x00000010))
(assert (= delta #x00000001)) (assert (= width #x00000008))
(assert (fits off len cap)) (assert (fits delta width len))
(assert (distinct (bvand (bvadd off delta) #x00000007) #x00000000)) (check-sat) (pop)
; 2 (separate integer composition lemma): apply obligation 1 to each extent.
(reset)
(set-logic QF_LIA)
(declare-const o Int)
(declare-const n Int)
(declare-const d Int)
(declare-const w Int)
(declare-const c Int)
(assert (and (<= 0 o) (<= 0 n) (<= 0 d) (<= 0 w) (<= (+ o n) c) (<= (+ d w) n)))
(push) (assert (> (+ o d w) c)) (check-sat) (pop)
; 4: nonempty load starts strictly before the exclusive end.
(push) (assert (> w 0)) (assert (>= (+ o d) c)) (check-sat) (pop)
