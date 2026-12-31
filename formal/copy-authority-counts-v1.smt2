; Abstract single mutable descendant: exact holder count, read-loan count,
; exclusive loan bit. Arbitrary nonnegative counts, not a graph copier.
(set-logic QF_LIA)
(declare-const h Int)
(declare-const r Int)
(declare-const x Bool)
(declare-const e Int)
; 0 shallow retain, 1 drop/detach holder, 2 start read, 3 end read,
; 4 start exclusive, 5 end exclusive, 6 deep copy (source unchanged), 7 write.
(define-fun inv ((h Int) (r Int) (x Bool)) Bool
  (and (>= h 0) (>= r 0) (=> x (and (= h 1) (= r 0)))))
(define-fun eligible () Bool (and (= h 1) (= r 0) (not x)))
(define-fun admit () Bool
 (or (and (= e 0) (> h 0) (not x))
     (and (= e 1) (> h 0) (not x))
     (and (= e 2) (> h 0) (not x))
     (and (= e 3) (> r 0))
     (and (= e 4) eligible)
     (and (= e 5) x)
     (and (= e 6) (> h 0) (not x))
     (and (= e 7) eligible)))
(define-fun nh () Int (ite admit (ite (= e 0) (+ h 1) (ite (= e 1) (- h 1) h)) h))
(define-fun nr () Int (ite admit (ite (= e 2) (+ r 1) (ite (= e 3) (- r 1) r)) r))
(define-fun nx () Bool (ite (and admit (= e 4)) true (ite (and admit (= e 5)) false x)))
(push) (assert (not (inv 1 0 false))) (check-sat) (pop)
(assert (inv h r x))
(assert (and (<= 0 e) (<= e 7)))
(push) (assert (not (inv nh nr nx))) (check-sat) (pop)
; shared descendant cannot admit plain write or exclusive loan
(push) (assert (and (>= h 2) (or (= e 4) (= e 7)) admit)) (check-sat) (pop)
; outstanding reader prevents mutation even after dropping a root
(push) (assert (and (> r 0) (or (= e 4) (= e 7)) admit)) (check-sat) (pop)
; exclusive loan prevents copying or dropping
(push) (assert (and x (or (= e 0) (= e 1) (= e 6)) admit)) (check-sat) (pop)
; denial is accounting-neutral
(push) (assert (and (not admit) (or (distinct nh h) (distinct nr r) (distinct nx x)))) (check-sat) (pop)
; shallow copy freezes previously writable descendant; deep copy preserves source rights
(push) (assert (and (= e 0) eligible admit (and (= nh 1) (= nr 0) (not nx)))) (check-sat) (pop)
(push) (assert (and (= e 6) admit (or (distinct nh h) (distinct nr r) (distinct nx x)))) (check-sat) (pop)
; dropping one of >=3 holders cannot restore write; outstanding read survives detach
(push) (assert (and (= e 1) (>= h 3) admit (< nh 2))) (check-sat) (pop)
(push) (assert (and (= e 1) (> r 0) admit (= nr 0))) (check-sat) (pop)
; exact recovery after final competing holder or read is gone
(push) (assert (and (= e 1) (= h 2) (= r 0) (not x) (not (and (= nh 1) (= nr 0) (not nx))))) (check-sat) (pop)
(push) (assert (and (= e 3) (= h 1) (= r 1) (not x) (not (and (= nh 1) (= nr 0) (not nx))))) (check-sat) (pop)
; counterexamples to relaxed checks: allow one remaining competing holder,
; ignore reader count, permit copying during exclusive loan.
(push) (assert (and (= h 2) (= r 0) (not x) (= e 7) (not admit))) (check-sat) (pop)
(push) (assert (and (= h 1) (> r 0) (not x) (= e 7) (not admit))) (check-sat) (pop)
(push) (assert (and x (= e 0) (> h 0) (not admit))) (check-sat) (pop)
