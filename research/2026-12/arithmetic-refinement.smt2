; Full-width addition/subtraction and guard selection; multiplication
; threshold lemma is over mathematical integers, not instruction translation.
(set-logic ALL)
(set-option :timeout 8000)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(define-fun min64 () (_ BitVec 64) #x8000000000000000)
(define-fun neg1 () (_ BitVec 64) #xffffffffffffffff)
(define-fun z () (_ BitVec 64) #x0000000000000000)
(define-fun wide ((x (_ BitVec 64))) (_ BitVec 65) ((_ sign_extend 1) x))
(define-fun add-over () Bool (distinct (bvadd (wide a) (wide b)) (wide (bvadd a b))))
(define-fun sub-over () Bool (distinct (bvsub (wide a) (wide b)) (wide (bvsub a b))))
(define-fun sign ((x (_ BitVec 64))) (_ BitVec 1) ((_ extract 63 63) x))
(push) (assert (distinct add-over (and (= (sign a) (sign b)) (distinct (sign a) (sign (bvadd a b)))))) (check-sat-using (then simplify bit-blast sat)) (pop)
(push) (assert (distinct sub-over (and (distinct (sign a) (sign b)) (distinct (sign a) (sign (bvsub a b)))))) (check-sat-using (then simplify bit-blast sat)) (pop)
; Div/rem instruction safety guards on actual 64-bit patterns.
(define-fun special () Bool (and (= a min64) (= b neg1)))
(define-fun reaches-divrem () Bool (and (distinct b z) (not special)))
(push) (assert (and reaches-divrem (or (= b z) special))) (check-sat) (pop)
(push) (assert (and (= b z) special)) (check-sat) (pop)
(push) (assert (and special (distinct (bvsrem a b) z))) (check-sat) (pop)
; Guarded multiply threshold: general positive magnitude bound, with Euclidean
; quotient/remainder relation explicit. Holds for either cap 2^63-1 or 2^63.
(declare-const x Int) (declare-const y Int) (declare-const q Int) (declare-const r Int) (declare-const cap Int)
(define-fun decomposition () Bool (and (>= x 0) (> y 0) (>= q 0) (<= 0 r) (< r y) (= cap (+ (* y q) r))))
(push) (assert (and decomposition (<= x q) (> (* x y) cap))) (check-sat) (pop)
(push) (assert (and decomposition (> x q) (<= (* x y) cap))) (check-sat) (pop)
; SAT controls: add/sub overflow, zero divisor, MIN/-1, threshold defect.
(push) (assert add-over) (check-sat) (pop)
(push) (assert sub-over) (check-sat) (pop)
(push) (assert (= b z)) (check-sat) (pop)
(push) (assert special) (check-sat) (pop)
(push) (assert (and decomposition (> x q) (> (* x y) cap))) (check-sat) (pop)
