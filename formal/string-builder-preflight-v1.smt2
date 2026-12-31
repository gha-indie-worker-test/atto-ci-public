; Scalar metadata model of reference/string-builder-preflight-v1.atto.
; Integer arithmetic: all admitted sums also fit signed 64-bit int.
(set-logic QF_LIA)
(declare-const used Int)
(declare-const cap Int)
(declare-const oldState Int)
(declare-const oldPending Int)
(declare-const incoming Int)
(declare-const nextState Int)
(declare-const nextPending Int)
(declare-const emitted Int)
(declare-const eof Bool)
(define-fun pendingValid ((s Int) (p Int)) Bool
  (or (and (= s 0) (= p 0))
      (and (= s 1) (<= 1 p) (<= p 3))
      (and (= s 2) (<= 1 p) (<= p 2))
      (and (<= 3 s) (<= s 7) (= p 1))))
(define-fun metadata () Bool
  (and (<= 0 used) (<= used cap) (<= cap 4294967295)
       (<= 0 incoming) (<= incoming 65536)
       (<= 0 emitted) (<= emitted 65539)
       (pendingValid oldState oldPending)
       (pendingValid nextState nextPending)))
(define-fun status () Int
  (ite (not metadata) 1
    (ite (and eof (distinct nextPending 0)) 2
      (ite (distinct (+ emitted nextPending) (+ oldPending incoming)) 3
        (ite (> emitted (- cap used)) 4 0)))))
; 1. Accepted append cannot exceed the ref32 capacity.
(push)
(assert (= status 0))
(assert (or (< (+ used emitted) 0) (> (+ used emitted) cap)))
(check-sat)
(pop)
; 2. Admitted counters fit the signed int representation before addition.
(push)
(assert metadata)
(assert (or (> (+ emitted nextPending) 9223372036854775807)
            (> (+ oldPending incoming) 9223372036854775807)))
(check-sat)
(pop)
; 3. At EOF accepted state is a scalar boundary.
(push)
(assert (= status 0))
(assert eof)
(assert (or (distinct nextPending 0) (distinct nextState 0)))
(check-sat)
(pop)
; 4. No accepted transition loses or duplicates bytes in accounting.
(push)
(assert (= status 0))
(assert (distinct (+ emitted nextPending) (+ oldPending incoming)))
(check-sat)
(pop)
; 5. A pending prefix never occupies more than three bytes.
(push)
(assert (= status 0))
(assert (or (< oldPending 0) (> oldPending 3) (< nextPending 0) (> nextPending 3)))
(check-sat)
(pop)
; 6. A failed metadata check takes precedence over any other status.
(push)
(assert (not metadata))
(assert (distinct status 1))
(check-sat)
(pop)
; Witness: zero output capacity can retain one pending byte.
(push)
(assert (= status 0))
(assert (= cap 0))
(assert (= incoming 1))
(assert (= oldPending 0))
(assert (= nextPending 1))
(assert (not eof))
(check-sat)
(pop)
; Negative control: removing byte-conservation admission admits data loss.
(push)
(assert metadata)
(assert (not eof))
(assert (<= emitted (- cap used)))
(assert (< (+ emitted nextPending) (+ oldPending incoming)))
(check-sat)
(pop)
