; Abstract fixed-capacity timer slot accounting. Not implementation refinement.
(set-logic QF_LIA)
(define-fun maxgen () Int 4294967295)
(declare-const cap Int)
(declare-const free Int)
(declare-const live Int)
(declare-const retired Int)
(declare-const g Int)
(declare-const op Int)
(assert (> cap 0))
(assert (and (<= 1 g) (<= g maxgen) (<= 0 op) (<= op 2)))
; 0 arm a free slot, 1 cancel/emit a live slot, 2 idle.
(define-fun inv ((F Int) (L Int) (R Int)) Bool
 (and (>= F 0) (>= L 0) (>= R 0) (= cap (+ F L R))))
(define-fun arm () Bool (and (= op 0) (> free 0)))
(define-fun release () Bool (and (= op 1) (> live 0)))
(define-fun recycle () Bool (and release (< g maxgen)))
(define-fun retire () Bool (and release (= g maxgen)))
(define-fun fn () Int (+ free (ite arm (- 1) 0) (ite recycle 1 0)))
(define-fun ln () Int (+ live (ite arm 1 0) (ite release (- 1) 0)))
(define-fun rn () Int (+ retired (ite retire 1 0)))
(define-fun gn () Int (ite retire 0 (ite recycle (+ g 1) g)))
(push) (assert (not (inv cap 0 0))) (check-sat) (pop)
(assert (inv free live retired))
(push) (assert (not (inv fn ln rn))) (check-sat) (pop)
; Denied capacity admission changes neither count nor selected generation.
(push) (assert (= op 0)) (assert (= free 0))
(assert (or (distinct fn free) (distinct ln live) (distinct rn retired) (distinct gn g))) (check-sat) (pop)
; Recycling strictly increases generation without exceeding the representable bound.
(push) (assert recycle) (assert (or (<= gn g) (> gn maxgen))) (check-sat) (pop)
; Exhausted identity retires rather than supplying a reusable slot.
(push) (assert retire) (assert (or (distinct fn free) (distinct rn (+ retired 1)) (distinct gn 0))) (check-sat) (pop)
; Release always consumes exactly one live slot, and retired count never decreases.
(push) (assert release) (assert (distinct ln (- live 1))) (check-sat) (pop)
(push) (assert (< rn retired)) (check-sat) (pop)
; Witnesses: ordinary reuse and exhaustion remain possible.
(push) (assert recycle) (assert (= g 1)) (assert (= gn 2)) (check-sat) (pop)
(push) (assert retire) (assert (= free 0)) (assert (= live 1)) (assert (= ln 0)) (check-sat) (pop)
