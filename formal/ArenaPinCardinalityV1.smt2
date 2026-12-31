; Arbitrary finite positive capacity. Prefix certificate represents exact cardinality.
; One-step pointwise induction, with separate zero-prefix and endpoint checks.
; The universal recurrence follows by instantiating i at every valid index.
(set-logic QF_AUFLIA)
(declare-const cap Int)
(declare-const i Int)
(declare-const j Int)
(declare-const op Int) ; 0 acquire, 1 release, 2 no change
(declare-const live (Array Int Bool))
(declare-const pref (Array Int Int))
(declare-const count Int)
(assert (> cap 0))
(assert (and (<= 0 i) (< i cap) (<= 0 j) (< j cap)))
(define-fun bit ((x Bool)) Int (ite x 1 0))
(define-fun delta () Int (ite (= op 0) 1 (ite (= op 1) (- 1) 0)))
(define-fun enabled () Bool
 (or (and (= op 0) (not (select live j)) (< count cap))
     (and (= op 1) (select live j) (> count 0)) (= op 2)))
(define-fun next-live () (Array Int Bool)
 (ite (= op 2) live (store live j (= op 0))))
(define-fun next-prefix ((x Int)) Int
 (+ (select pref x) (ite (> x j) delta 0)))
(define-fun next-count () Int (+ count delta))
(assert (= (select pref 0) 0))
(assert (= (select pref (+ i 1)) (+ (select pref i) (bit (select live i)))))
(assert (= count (select pref cap)))
(assert (<= 0 count cap))
; 1 empty initialization recurrence
(push) (assert (not (= 0 (+ 0 (bit false))))) (check-sat) (pop)
; 2 base of prefix certificate preserved
(push) (assert enabled) (assert (not (= (next-prefix 0) 0))) (check-sat) (pop)
; 3 pointwise recurrence preserved for arbitrary index, including touched entry
(push) (assert enabled) (assert (not (= (next-prefix (+ i 1)) (+ (next-prefix i) (bit (select next-live i)))))) (check-sat) (pop)
; 4 endpoint equals maintained count
(push) (assert enabled) (assert (not (= (next-prefix cap) next-count))) (check-sat) (pop)
; 5 maintained count stays in range
(push) (assert enabled) (assert (not (<= 0 next-count cap))) (check-sat) (pop)
; 6 release never changes another entry
(push) (assert enabled) (assert (= op 1)) (assert (not (= i j))) (assert (not (= (select next-live i) (select live i)))) (check-sat) (pop)
; 7 duplicate release denied
(push) (assert enabled) (assert (= op 1)) (assert (not (select live j))) (check-sat) (pop)
; 8 acquisition cannot overwrite a live entry
(push) (assert enabled) (assert (= op 0)) (assert (select live j)) (check-sat) (pop)
; 9 mutant: decrement on duplicate release violates local prefix recurrence
(push) (assert (= op 1)) (assert (= i j)) (assert (not (select live j))) (assert (not (= (next-prefix (+ i 1)) (+ (next-prefix i) (bit (select next-live i)))))) (check-sat) (pop)
; 10 mutant: count not updated on valid release breaks endpoint
(push) (assert enabled) (assert (= op 1)) (assert (not (= (next-prefix cap) count))) (check-sat) (pop)
; 11 mutant: acquisition increments count without setting live entry
(push) (assert enabled) (assert (= op 0)) (assert (= i j)) (assert (not (= (next-prefix (+ i 1)) (+ (next-prefix i) (bit (select live i)))))) (check-sat) (pop)
