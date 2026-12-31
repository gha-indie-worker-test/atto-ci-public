; Exact finite-width arithmetic of rank verifier guards, not compiler cost certification.
(set-logic QF_BV)
; u64 representation domain
(push)
(declare-const b_u64 (_ BitVec 64))
(declare-const r_u64 (_ BitVec 64))
(declare-const c_u64 (_ BitVec 64))
(declare-const w_u64 (_ BitVec 64))
(define-fun sum_u64 () (_ BitVec 64) (bvadd r_u64 c_u64))
(assert (and (bvugt b_u64 (_ bv0 64)) (bvule b_u64 #xffffffffffffffff) (bvule r_u64 #xffffffffffffffff) (bvule c_u64 #xffffffffffffffff) (bvule w_u64 #xffffffffffffffff) (bvugt c_u64 (_ bv0 64))))
; Guarded sum is exact in 65 bits, bounded, and strictly increases.
(push) (assert (bvule r_u64 b_u64)) (assert (bvule c_u64 (bvsub b_u64 r_u64))) (assert (not (and (= ((_ zero_extend 1) sum_u64) (bvadd ((_ zero_extend 1) r_u64) ((_ zero_extend 1) c_u64))) (bvule sum_u64 b_u64) (bvugt sum_u64 r_u64)))) (check-sat) (pop)
; Guard is equivalent to mathematical widened sum <= budget.
(push) (assert (distinct (and (bvule r_u64 b_u64) (bvule c_u64 (bvsub b_u64 r_u64))) (bvule (bvadd ((_ zero_extend 1) r_u64) ((_ zero_extend 1) c_u64)) ((_ zero_extend 1) b_u64)))) (check-sat) (pop)
; Accepted uncut edge strictly increases rank.
(push) (assert (bvule r_u64 b_u64)) (assert (bvule c_u64 (bvsub b_u64 r_u64))) (assert (bvuge w_u64 sum_u64)) (assert (bvule w_u64 r_u64)) (check-sat) (pop)
; Negative control: subtraction without rank<=budget permits invalid rank.
(push) (assert (bvugt r_u64 b_u64)) (assert (bvule c_u64 (bvsub b_u64 r_u64))) (check-sat) (pop)
; Boundary is reachable exactly at representation cap.
(push) (assert (= b_u64 #xffffffffffffffff)) (assert (= r_u64 (bvsub b_u64 (_ bv1 64)))) (assert (= c_u64 (_ bv1 64))) (assert (= sum_u64 b_u64)) (check-sat) (pop)
(pop)
; i63 representation domain
(push)
(declare-const b_i63 (_ BitVec 64))
(declare-const r_i63 (_ BitVec 64))
(declare-const c_i63 (_ BitVec 64))
(declare-const w_i63 (_ BitVec 64))
(define-fun sum_i63 () (_ BitVec 64) (bvadd r_i63 c_i63))
(assert (and (bvugt b_i63 (_ bv0 64)) (bvule b_i63 #x7fffffffffffffff) (bvule r_i63 #x7fffffffffffffff) (bvule c_i63 #x7fffffffffffffff) (bvule w_i63 #x7fffffffffffffff) (bvugt c_i63 (_ bv0 64))))
; Guarded sum is exact in 65 bits, bounded, and strictly increases.
(push) (assert (bvule r_i63 b_i63)) (assert (bvule c_i63 (bvsub b_i63 r_i63))) (assert (not (and (= ((_ zero_extend 1) sum_i63) (bvadd ((_ zero_extend 1) r_i63) ((_ zero_extend 1) c_i63))) (bvule sum_i63 b_i63) (bvugt sum_i63 r_i63)))) (check-sat) (pop)
; Guard is equivalent to mathematical widened sum <= budget.
(push) (assert (distinct (and (bvule r_i63 b_i63) (bvule c_i63 (bvsub b_i63 r_i63))) (bvule (bvadd ((_ zero_extend 1) r_i63) ((_ zero_extend 1) c_i63)) ((_ zero_extend 1) b_i63)))) (check-sat) (pop)
; Accepted uncut edge strictly increases rank.
(push) (assert (bvule r_i63 b_i63)) (assert (bvule c_i63 (bvsub b_i63 r_i63))) (assert (bvuge w_i63 sum_i63)) (assert (bvule w_i63 r_i63)) (check-sat) (pop)
; Negative control: subtraction without rank<=budget permits invalid rank.
(push) (assert (bvugt r_i63 b_i63)) (assert (bvule c_i63 (bvsub b_i63 r_i63))) (check-sat) (pop)
; Boundary is reachable exactly at representation cap.
(push) (assert (= b_i63 #x7fffffffffffffff)) (assert (= r_i63 (bvsub b_i63 (_ bv1 64)))) (assert (= c_i63 (_ bv1 64))) (assert (= sum_i63 b_i63)) (check-sat) (pop)
(pop)
; js53 representation domain
(push)
(declare-const b_js53 (_ BitVec 64))
(declare-const r_js53 (_ BitVec 64))
(declare-const c_js53 (_ BitVec 64))
(declare-const w_js53 (_ BitVec 64))
(define-fun sum_js53 () (_ BitVec 64) (bvadd r_js53 c_js53))
(assert (and (bvugt b_js53 (_ bv0 64)) (bvule b_js53 #x001fffffffffffff) (bvule r_js53 #x001fffffffffffff) (bvule c_js53 #x001fffffffffffff) (bvule w_js53 #x001fffffffffffff) (bvugt c_js53 (_ bv0 64))))
; Guarded sum is exact in 65 bits, bounded, and strictly increases.
(push) (assert (bvule r_js53 b_js53)) (assert (bvule c_js53 (bvsub b_js53 r_js53))) (assert (not (and (= ((_ zero_extend 1) sum_js53) (bvadd ((_ zero_extend 1) r_js53) ((_ zero_extend 1) c_js53))) (bvule sum_js53 b_js53) (bvugt sum_js53 r_js53)))) (check-sat) (pop)
; Guard is equivalent to mathematical widened sum <= budget.
(push) (assert (distinct (and (bvule r_js53 b_js53) (bvule c_js53 (bvsub b_js53 r_js53))) (bvule (bvadd ((_ zero_extend 1) r_js53) ((_ zero_extend 1) c_js53)) ((_ zero_extend 1) b_js53)))) (check-sat) (pop)
; Accepted uncut edge strictly increases rank.
(push) (assert (bvule r_js53 b_js53)) (assert (bvule c_js53 (bvsub b_js53 r_js53))) (assert (bvuge w_js53 sum_js53)) (assert (bvule w_js53 r_js53)) (check-sat) (pop)
; Negative control: subtraction without rank<=budget permits invalid rank.
(push) (assert (bvugt r_js53 b_js53)) (assert (bvule c_js53 (bvsub b_js53 r_js53))) (check-sat) (pop)
; Boundary is reachable exactly at representation cap.
(push) (assert (= b_js53 #x001fffffffffffff)) (assert (= r_js53 (bvsub b_js53 (_ bv1 64)))) (assert (= c_js53 (_ bv1 64))) (assert (= sum_js53 b_js53)) (check-sat) (pop)
(pop)
; Native wrapped addition can appear within budget without subtraction guard.
(declare-const x (_ BitVec 64))
(declare-const y (_ BitVec 64))
(assert (= x #xffffffffffffffff))
(assert (= y (_ bv1 64)))
(assert (bvule (bvadd x y) x))
(assert (bvugt (bvadd ((_ zero_extend 1) x) ((_ zero_extend 1) y)) ((_ zero_extend 1) x)))
(check-sat)
