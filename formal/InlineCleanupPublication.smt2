; Abstract committed-record accounting with partial capture construction.
; Arbitrary finite record capacity, arbitrary finite capture quota.
; Atomic trusted transitions only; no scheduler or typed destructor proof.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const quota Int)
(declare-const depth Int)
(declare-const built Int)
(declare-const target Int)
(declare-const phase Int)
(declare-const commits Int)
(declare-const finished Int)
(declare-const failed Int)
(declare-const op Int)
(declare-const count Int)
; phases open=0 build=1 rollback=2 sealed=3 handler=4 quarantine=5 retired=6
; ops reserve=0 construct=1 publish=2 abort=3 drop-prefix=4 rollback-end=5
; seal=6 claim=7 finish=8 fail=9 retire=10
(define-fun inv ((d Int)(b Int)(t Int)(s Int)(c Int)(f Int)(e Int)) Bool
 (and (<= 0 d cap) (<= 0 b t quota) (<= 0 s 6)
      (<= 0 f) (<= 0 e 1) (<= 0 c cap)
      (= c (+ d f e (ite (= s 4) 1 0)))
      (=> (<= s 2) (= f 0))
      (=> (or (= s 1) (= s 2)) (< d cap))
      (=> (and (distinct s 1) (distinct s 2)) (and (= b 0) (= t 0)))
      (=> (= s 5) (= e 1))
      (=> (distinct s 5) (= e 0))
      (=> (= s 6) (and (= d 0) (= c f)))))
; c counts successful registrations since open. This profile does not pop
; committed records until sealed, hence c <= cap.
(define-fun allowed () Bool
 (or (and (= op 0) (= phase 0) (< depth cap) (<= 0 count quota))
     (and (= op 1) (= phase 1) (< built target))
     (and (= op 2) (= phase 1) (= built target))
     (and (= op 3) (= phase 1))
     (and (= op 4) (= phase 2) (> built 0))
     (and (= op 5) (= phase 2) (= built 0))
     (and (= op 6) (= phase 0))
     (and (= op 7) (= phase 3) (> depth 0))
     (and (= op 8) (= phase 4))
     (and (= op 9) (= phase 4))
     (and (= op 10) (= phase 3) (= depth 0))))
(define-fun nd () Int (ite (and allowed (= op 2)) (+ depth 1)
 (ite (and allowed (= op 7)) (- depth 1) depth)))
(define-fun nb () Int (ite (and allowed (= op 1)) (+ built 1)
 (ite (and allowed (= op 4)) (- built 1)
 (ite (and allowed (= op 2)) 0 built))))
(define-fun nt () Int (ite (and allowed (= op 0)) count
 (ite (and allowed (or (= op 2) (= op 5))) 0 target)))
(define-fun ns () Int (ite allowed
 (ite (= op 0) 1 (ite (= op 2) 0 (ite (= op 3) 2
 (ite (= op 5) 0 (ite (= op 6) 3 (ite (= op 7) 4
 (ite (= op 8) 3 (ite (= op 9) 5 (ite (= op 10) 6 phase))))))))) phase))
(define-fun nc () Int (ite (and allowed (= op 2)) (+ commits 1) commits))
(define-fun nf () Int (ite (and allowed (= op 8)) (+ finished 1) finished))
(define-fun ne () Int (ite (and allowed (= op 9)) (+ failed 1) failed))
(assert (and (>= cap 1) (>= quota 0)))
; Initial state.
(push) (assert (not (inv 0 0 0 0 0 0 0))) (check-sat) (pop)
(assert (inv depth built target phase commits finished failed))
; Induction, including denied operations.
(push) (assert (not (inv nd nb nt ns nc nf ne))) (check-sat) (pop)
; No publication of partial record.
(push) (assert (= op 2)) (assert (< built target)) (assert allowed) (check-sat) (pop)
; No construction when record capacity is exhausted.
(push) (assert (= op 0)) (assert (= depth cap)) (assert allowed) (check-sat) (pop)
; Rollback cannot change committed record count or depth.
(push) (assert (or (= op 3) (= op 4) (= op 5))) (assert (or (distinct nc commits) (distinct nd depth))) (check-sat) (pop)
; No retirement while a handler is in flight, even if depth is zero.
(push) (assert (= op 10)) (assert (= phase 4)) (assert allowed) (check-sat) (pop)
; Quarantine cannot admit any operation.
(push) (assert (= phase 5)) (assert allowed) (check-sat) (pop)
; Retired means all committed records finished, none failed.
(push) (assert (= ns 6)) (assert (or (distinct nc nf) (distinct ne 0))) (check-sat) (pop)
; A denial preserves all logical fields.
(push) (assert (not allowed)) (assert (or (distinct nd depth) (distinct nb built) (distinct nt target) (distinct ns phase) (distinct nc commits) (distinct nf finished) (distinct ne failed))) (check-sat) (pop)
; Nonvacuity and mutation controls.
; A partial record exists: erroneous publish would violate completeness.
(push) (assert (= phase 1)) (assert (< built target)) (assert (= op 2)) (assert (not allowed)) (check-sat) (pop)
; Actual publish possible.
(push) (assert (= op 2)) (assert allowed) (assert (= nc (+ commits 1))) (check-sat) (pop)
; In-flight final handler exists: depth-only retirement would lose it.
(push) (assert (= phase 4)) (assert (= depth 0)) (assert (not (inv depth built target 6 commits finished failed))) (check-sat) (pop)
; Fatal handler path can enter quarantine.
(push) (assert (= op 9)) (assert allowed) (assert (= ns 5)) (check-sat) (pop)
; Fully drained successful retirement possible.
(push) (assert (= op 10)) (assert allowed) (assert (> commits 0)) (assert (= ns 6)) (check-sat) (pop)
