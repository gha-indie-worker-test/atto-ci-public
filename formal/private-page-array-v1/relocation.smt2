; Pointwise private-page bump relocation reference, in i64 cells.
; A full positive power-of-two region is replaced with double capacity.
; Mathematical integers, abstract payload array, atomic operations.
(set-logic QF_AUFLIA)
(declare-const mem (Array Int Int))
(declare-const base Int)
(declare-const cap Int)
(declare-const used Int)
(declare-const budget Int)
(declare-const index Int)
(declare-const value Int)
(assert (or (= cap 1) (= cap 2) (= cap 4) (= cap 8) (= cap 16)))
(assert (and (<= 0 base) (<= (+ base cap) used 31) (<= 0 budget 248)))
(define-fun new_used () Int (+ used (* 2 cap)))
(define-fun admitted () Bool (and (< cap 16) (<= (* 8 new_used) budget)))
(define-fun out ((i Int)) Int
  (ite (not admitted) (select mem i)
    (ite (and (<= used i) (< i (+ used cap))) (select mem (+ base (- i used)))
      (ite (= i (+ used cap)) value
        (ite (and (<= base i) (< i (+ base cap))) 0 (select mem i))))))
; Old and new ranges disjoint.
(push)(assert admitted)(assert (< used (+ base cap)))(check-sat)(pop)
; All replacement cells are inside admitted logical page prefix.
(push)(assert admitted)(assert (> new_used 31))(check-sat)(pop)
; Every initialized old cell preserved at new location.
(push)(assert admitted)(assert (<= 0 index))(assert (< index cap))
(assert (distinct (out (+ used index)) (select mem (+ base index))))(check-sat)(pop)
; Appended cell exact.
(push)(assert admitted)(assert (distinct (out (+ used cap)) value))(check-sat)(pop)
; Scrub does not leave old payload.
(push)(assert admitted)(assert (<= 0 index))(assert (< index cap))
(assert (distinct (out (+ base index)) 0))(check-sat)(pop)
; Writes outside old range and new initialized prefix forbidden.
(push)(assert admitted)
(assert (not (and (<= base index) (< index (+ base cap)))))
(assert (not (and (<= used index) (<= index (+ used cap)))))
(assert (distinct (out index) (select mem index)))(check-sat)(pop)
; Denial leaves memory unchanged at every selected cell.
(push)(assert (not admitted))(assert (distinct (out index) (select mem index)))(check-sat)(pop)
; Admitted and denied operations both reachable.
(push)(assert admitted)(assert (= cap 8))(check-sat)(pop)
(push)(assert (not admitted))(assert (= cap 8))(check-sat)(pop)
; Weakened rules admit stale bytes, off-by-one copy, refund-old budget.
(push)(assert admitted)(assert (distinct (select mem base) 0))(check-sat)(pop)
(push)(assert admitted)(assert (distinct (select mem base) (select mem (+ base 1))))(check-sat)(pop)
(push)(assert (< cap 16))(assert (<= (* 8 (+ used cap)) budget))(assert (not admitted))(check-sat)(pop)
