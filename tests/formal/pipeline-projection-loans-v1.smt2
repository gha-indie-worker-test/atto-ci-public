; Abstract tree projection paths represented by nonempty half-open leaf intervals.
; Well-formed tree paths are nested or disjoint; aliases outside this tree are excluded.
; Each live loan is read (0) or write (1). Any overlapping write conflicts.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const d Int)
(declare-const x Int)
(declare-const y Int)
(declare-const u Int)
(declare-const v Int)
(define-fun valid ((a Int) (b Int)) Bool (and (<= 0 a) (< a b)))
(define-fun overlap ((a Int) (b Int) (c Int) (d Int)) Bool (and (< a d) (< c b)))
(define-fun compatible ((a Int) (b Int) (x Int) (c Int) (d Int) (y Int)) Bool
 (or (not (overlap a b c d)) (and (= x 0) (= y 0))))
(assert (and (valid a b) (valid c d) (valid u v) (<= 0 x 1) (<= 0 y 1)))
; Two read loans may overlap.
(push)
(assert (and (= x 0) (= y 0) (not (compatible a b x c d y))))
(check-sat)
(pop)
; Disjoint sibling paths admit even two write loans.
(push)
(assert (and (<= b c) (= x 1) (= y 1) (not (compatible a b x c d y))))
(check-sat)
(pop)
; A write to an ancestor conflicts with any live descendant loan.
(push)
(assert (and (<= a c) (<= d b) (= x 1) (compatible a b x c d y)))
(check-sat)
(pop)
; Moving a descendant of a live loan cannot pass the no-live-loan gate.
(push)
(assert (and (<= a u) (<= v b) (not (overlap a b u v))))
(check-sat)
(pop)
; Negative: exact-path-only conflict check misses a proper descendant.
(push)
(assert (and (<= a c) (<= d b) (or (< a c) (< d b)) (= x 1)
  (not (and (= a c) (= b d))) (not (compatible a b x c d y))))
(check-sat)
(pop)
; Negative: treating all immutable loans as nonconflicting misses writer/reader.
(push)
(assert (and (= x 0) (= y 1) (overlap a b c d) (not (compatible a b x c d y))))
(check-sat)
(pop)
