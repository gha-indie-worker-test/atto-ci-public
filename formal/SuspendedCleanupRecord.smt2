; Abstract fixed-capacity serial cleanup driver with retained active record.
; Pending resumes require an external authenticated wake (assumed).
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const total Int)
(declare-const left Int)
(declare-const done Int)
(declare-const failed Int)
(declare-const phase Int)
(declare-const seq Int)
(declare-const limit Int)
(declare-const presented Int)
(declare-const op Int)
; phase: 0 sealed, 1 running handler, 2 pending, 3 quarantine, 4 drained, 5 retired
; op: 0 start, 1 park, 2 wake, 3 finish, 4 fail, 5 publish drain, 6 retire
(define-fun inv ((l Int)(d Int)(f Int)(p Int)(s Int)) Bool
 (and (<= 0 l total) (<= 0 d total) (<= 0 f 1)
      (= total (+ l d f)) (<= 0 p 5) (<= 0 s limit)
      (=> (or (= p 1) (= p 2)) (> l 0))
      (=> (= p 2) (> s 0))
      (=> (= p 3) (= f 1))
      (=> (distinct p 3) (= f 0))
      (=> (>= p 4) (= l 0))))
(define-fun allowed () Bool
 (or (and (= op 0) (= phase 0) (> left 0))
     (and (= op 1) (= phase 1) (< seq limit))
     (and (= op 2) (= phase 2) (= presented seq))
     (and (= op 3) (= phase 1))
     (and (= op 4) (= phase 1))
     (and (= op 5) (= phase 0) (= left 0))
     (and (= op 6) (= phase 4))))
(define-fun nl () Int (ite (and allowed (or (= op 3) (= op 4))) (- left 1) left))
(define-fun nd () Int (ite (and allowed (= op 3)) (+ done 1) done))
(define-fun nf () Int (ite (and allowed (= op 4)) 1 failed))
(define-fun ns () Int (ite (and allowed (= op 1)) (+ seq 1) seq))
(define-fun np () Int (ite allowed (ite (= op 0) 1 (ite (= op 1) 2
 (ite (= op 2) 1 (ite (= op 3) 0 (ite (= op 4) 3 (ite (= op 5) 4 5)))))) phase))
(assert (and (>= cap 0) (<= 0 total cap) (>= limit 1)))
(push) (assert (not (inv total 0 0 0 0))) (check-sat) (pop)
(assert (inv left done failed phase seq))
; Induction over all allowed and rejected operations.
(push) (assert (not (inv nl nd nf np ns))) (check-sat) (pop)
; Pending handler retains the record and capture ownership.
(push) (assert (= op 1)) (assert allowed) (assert (or (distinct nl left) (distinct nd done))) (check-sat) (pop)
; Old or future sequence cannot resume.
(push) (assert (= op 2)) (assert (distinct presented seq)) (assert allowed) (check-sat) (pop)
; Pending cannot publish or retire, including final record.
(push) (assert (= phase 2)) (assert (or (= op 5) (= op 6))) (assert allowed) (check-sat) (pop)
; Pending cannot directly finish or start another handler.
(push) (assert (= phase 2)) (assert (or (= op 0) (= op 3))) (assert allowed) (check-sat) (pop)
; Fatal failure blocks all further operations.
(push) (assert (= phase 3)) (assert allowed) (check-sat) (pop)
; Exhaustion does not wrap the wake sequence.
(push) (assert (= op 1)) (assert (= seq limit)) (assert allowed) (check-sat) (pop)
; Retired means all records completed, none failed.
(push) (assert (= np 5)) (assert (or (distinct nd total) (distinct nf 0))) (check-sat) (pop)
; Rejected operation is unchanged.
(push) (assert (not allowed)) (assert (or (distinct nl left) (distinct nd done) (distinct nf failed) (distinct np phase) (distinct ns seq))) (check-sat) (pop)
; Nonvacuity and negative controls.
(push) (assert (= phase 1)) (assert (= left 1)) (assert (= op 1)) (assert allowed) (check-sat) (pop)
(push) (assert (= phase 2)) (assert (= op 2)) (assert (< presented seq)) (assert (not allowed)) (check-sat) (pop)
(push) (assert (= phase 2)) (assert (= left 1)) (assert (not (inv left done failed 4 seq))) (check-sat) (pop)
(push) (assert (= op 4)) (assert allowed) (assert (= np 3)) (check-sat) (pop)
(push) (assert (= op 6)) (assert allowed) (assert (> total 0)) (check-sat) (pop)
