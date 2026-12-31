; HOST MODEL ONLY: candidate fixed-size closed scalar Pattern descriptor layout.
; No public ABI, compiler refinement, pointer provenance or runtime lifetime proof.
(set-logic QF_BV)
(declare-const base (_ BitVec 64))
(declare-const extent (_ BitVec 64))
(declare-const count (_ BitVec 64))
(declare-const index (_ BitVec 64))
(define-fun w ((x (_ BitVec 64))) (_ BitVec 128) ((_ zero_extend 64) x))
(define-fun bytes () (_ BitVec 128) (bvmul (w count) (_ bv16 128)))
(define-fun offset () (_ BitVec 128) (bvmul (w index) (_ bv16 128)))
(define-fun end () (_ BitVec 128) (bvadd (w base) (w extent)))
(define-fun addr () (_ BitVec 128) (bvadd (w base) offset))
(define-fun admitted () Bool (and (bvule count (_ bv4096 64)) (= (bvand base (_ bv15 64)) (_ bv0 64)) (bvule bytes (w extent)) (bvule end (_ bv18446744073709551615 128))))
; A selected descriptor fits the admitted storage extent without wrap.
(push) (assert admitted) (assert (bvult index count)) (assert (bvugt (bvadd addr (_ bv16 128)) end)) (check-sat) (pop)
; A selected descriptor starts at an aligned and representable address.
(push) (assert admitted) (assert (bvult index count)) (assert (or (bvugt addr (_ bv18446744073709551615 128)) (distinct (bvand addr (_ bv15 128)) (_ bv0 128)))) (check-sat) (pop)
; Narrowing a checked offset is exact.
(push) (assert admitted) (assert (bvult index count)) (assert (distinct ((_ zero_extend 64) ((_ extract 63 0) offset)) offset)) (check-sat) (pop)
; Zero-length descriptors never admit a read.
(push) (assert admitted) (assert (= count (_ bv0 64))) (assert (bvult index count)) (check-sat) (pop)
; Distinct legal indices select distinct records.
(declare-const j (_ BitVec 64))
(push) (assert admitted) (assert (bvult index count)) (assert (bvult j count)) (assert (distinct index j)) (assert (= offset (bvmul (w j) (_ bv16 128)))) (check-sat) (pop)
; Mutant: inclusive rather than exclusive index allows a one-past-end read.
(push) (assert admitted) (assert (= (w extent) bytes)) (assert (= index count)) (assert (bvugt (bvadd addr (_ bv16 128)) end)) (check-sat) (pop)
; Mutant: wrapped 64-bit size check can admit huge descriptor counts.
(push) (assert (bvugt count (_ bv4096 64))) (assert (bvule (bvmul count (_ bv16 64)) extent)) (assert (bvugt bytes (w extent))) (check-sat) (pop)
; Mutant: omitted end representability check can admit a wrapping allocation.
(push) (assert (bvule count (_ bv4096 64))) (assert (= (bvand base (_ bv15 64)) (_ bv0 64))) (assert (bvule bytes (w extent))) (assert (bvult index count)) (assert (bvugt (bvadd addr (_ bv16 128)) (_ bv18446744073709551615 128))) (check-sat) (pop)
