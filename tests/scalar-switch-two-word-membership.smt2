; HOST ONLY: two-word closed membership, not production lowering or ABI.
(set-logic QF_BV)
(declare-const lo (_ BitVec 64))
(declare-const hi (_ BitVec 64))
(declare-const x (_ BitVec 64))
(declare-const low (_ BitVec 64))
(declare-const high (_ BitVec 64))
(define-fun span () (_ BitVec 64) (bvsub hi lo))
(define-fun delta () (_ BitVec 64) (bvsub x lo))
(define-fun inside () Bool (and (bvsle lo x) (bvsle x hi)))
(define-fun admitted () Bool (and (bvsle lo hi) (bvult span (_ bv128 64))))
(define-fun shift () (_ BitVec 64) (bvand delta (_ bv63 64)))
(define-fun word () (_ BitVec 64) (ite (bvult delta (_ bv64 64)) low high))
(define-fun optimized () Bool (and (bvule delta span) (= (bvand (bvlshr word shift) (_ bv1 64)) (_ bv1 64))))
(define-fun reference () Bool (and inside (= (bvand (bvlshr (concat high low) ((_ zero_extend 64) delta)) (_ bv1 128)) (_ bv1 128))))
; Signed interval equals bounded modular offset; valid across signed zero.
(push) (assert admitted) (assert (distinct inside (bvule delta span))) (check-sat) (pop)
; All shift counts are safe even on speculative/out-of-range paths.
(push) (assert (bvuge shift (_ bv64 64))) (check-sat) (pop)
; Word extraction equals full mask for any in-range delta, arbitrary mask bits.
(push) (assert (bvult delta (_ bv128 64))) (assert (distinct (= (bvand (bvlshr word shift) (_ bv1 64)) (_ bv1 64)) (= (bvand (bvlshr (concat high low) ((_ zero_extend 64) delta)) (_ bv1 128)) (_ bv1 128)))) (check-sat) (pop)
; End-to-end equality, split into range and extraction lemmas above.
(push) (assert admitted) (assert (distinct reference optimized)) (check-sat) (pop)
; Mutant: missing range gate allows out-of-range alias.
(push) (assert admitted) (assert (not inside)) (assert (= (bvand (bvlshr word shift) (_ bv1 64)) (_ bv1 64))) (check-sat) (pop)
; Mutant: choose low word for the entire interval.
(push) (assert admitted) (assert inside) (assert (bvuge delta (_ bv64 64))) (assert (distinct (= (bvand (bvlshr low shift) (_ bv1 64)) (_ bv1 64)) optimized)) (check-sat) (pop)
; Mutant: unmasked LLVM shift count is not always within width.
(push) (assert admitted) (assert inside) (assert (bvuge delta (_ bv64 64))) (check-sat) (pop)
