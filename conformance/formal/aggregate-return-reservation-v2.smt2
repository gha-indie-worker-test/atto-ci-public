; Two stale reservation snapshots in a serialized contextual arena.
; The arena cursor is monotonic within one incarnation; reset/reuse increments
; generation. Mathematical integers model checked unsigned 64-bit arithmetic.
(set-logic QF_LIA)
(define-fun U () Int 18446744073709551615)
(declare-const base Int)
(declare-const cursor Int)
(declare-const limit Int)
(declare-const gen Int)
(declare-const g1 Int)
(declare-const g2 Int)
(declare-const c1 Int)
(declare-const c2 Int)
(declare-const size1 Int)
(declare-const size2 Int)
(declare-const ready1 Bool)
(declare-const ready2 Bool)
(assert (<= 0 base cursor limit U))
(assert (<= 1 gen U))
(assert (<= 1 g1 U))
(assert (<= 1 g2 U))
(assert (<= 0 c1 U))
(assert (<= 0 c2 U))
(assert (<= 1 size1 U))
(assert (<= 1 size2 U))
(define-fun align16 ((x Int)) Int (* 16 (div (+ x 15) 16)))
(define-fun start1 () Int (align16 c1))
(define-fun end1 () Int (+ start1 size1))
(define-fun start2 () Int (align16 c2))
(define-fun end2 () Int (+ start2 size2))
(define-fun admit1 () Bool (and ready1 (= gen g1) (= cursor c1) (<= end1 limit)))
(define-fun after1 () Int (ite admit1 end1 cursor))
(define-fun admit2 () Bool (and ready2 (= gen g2) (= after1 c2) (<= end2 limit)))
(define-fun after2 () Int (ite admit2 end2 after1))
; Both claims cannot overlap under serialized admission.
(push)(assert admit1)(assert admit2)(assert (< start2 end1))(check-sat)(pop)
; Two claims from one cursor cannot both succeed (positive size).
(push)(assert (= c1 c2))(assert admit1)(assert admit2)(check-sat)(pop)
; Cursor never retreats or exceeds limit, even on a denied claim.
(push)(assert (not (<= cursor after1 after2 limit)))(check-sat)(pop)
; No stale incarnation may commit even when cursor is identical after reset.
(push)(assert (not (= gen g2)))(assert admit2)(check-sat)(pop)
; If first claim denied, second sees unchanged cursor; no speculative advance.
(push)(assert (not admit1))(assert (not (= after1 cursor)))(check-sat)(pop)
; Exhausted generation cannot legally be advanced without exceeding u64.
(declare-const nextGen Int)
(push)(assert (= gen U))(assert (<= 1 nextGen U))(assert (> nextGen gen))(check-sat)(pop)
; SAT: both sequential claims can succeed with correct fresh snapshots.
(push)(assert admit1)(assert admit2)(check-sat)(pop)
; SAT: stale cursor guard omitted causes overlapping claims.
(push)(assert admit1)(assert ready2)(assert (= gen g2))(assert (= c1 c2))(assert (<= end2 limit))(assert (< start2 end1))(assert (not admit2))(check-sat)(pop)
; SAT: cursor identity alone cannot detect stale incarnation after reset.
(push)(assert (not (= gen g2)))(assert ready2)(assert (= after1 c2))(assert (<= end2 limit))(assert (not admit2))(check-sat)(pop)
; SAT: omitting padded extent admits a reservation exceeding capacity.
(push)(assert ready1)(assert (= gen g1))(assert (= cursor c1))(assert (<= (+ c1 size1) limit))(assert (> end1 limit))(assert (not admit1))(check-sat)(pop)
