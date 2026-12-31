; Abstract two-phase exceptional routing and cleanup, not a backend lowering proof.
; Frames are inner-first. 0=other,1=catch,2=trap,3=recover,4=cleanup.
; Effects: 0=throw,1=raise,2=panic,3=cancel. Payload is logical identity.
(set-logic AUFLIA)
(set-option :timeout 10000)
(declare-const effect Int)
(declare-const original Int)
(declare-const n Int)
(declare-const i Int)
(declare-const ordinary Int)
(declare-const recovery Int)
(declare-fun frame (Int) Int)
(declare-fun matches (Int) Bool)
(assert (and (<= 0 effect 3) (<= 0 n)))
(define-fun is_ordinary ((j Int)) Bool
  (and (= effect 0) (or (and (= (frame j) 1) (matches j)) (= (frame j) 2))))
(define-fun is_recovery ((j Int)) Bool
  (and (or (= effect 0) (= effect 1)) (= (frame j) 3)))
(define-fun no_ordinary ((k Int)) Bool
  (forall ((j Int)) (=> (and (<= 0 j) (< j k)) (not (is_ordinary j)))))
(define-fun no_recovery ((k Int)) Bool
  (forall ((j Int)) (=> (and (<= 0 j) (< j k)) (not (is_recovery j)))))
(define-fun inv ((k Int) (o Int) (r Int)) Bool
  (and (<= 0 k n)
       (or (and (= o (- 1)) (no_ordinary k))
           (and (<= 0 o) (< o k) (is_ordinary o) (no_ordinary o)))
       (or (and (= r (- 1)) (no_recovery k))
           (and (<= 0 r) (< r k) (is_recovery r) (no_recovery r)))))
; 1: empty search.
(push) (assert (not (inv 0 (- 1) (- 1)))) (check-sat) (pop)
; 2: preserve earliest candidates over arbitrary-length search.
(push)
(assert (and (inv i ordinary recovery) (< i n)))
(define-fun next_ordinary () Int (ite (and (= ordinary (- 1)) (is_ordinary i)) i ordinary))
(define-fun next_recovery () Int (ite (and (= recovery (- 1)) (is_recovery i)) i recovery))
(assert (not (inv (+ i 1) next_ordinary next_recovery))) (check-sat) (pop)
; Freeze chosen handler after complete search. Sentinel n = boundary, not a handler.
(assert (inv n ordinary recovery))
(define-fun target () Int (ite (>= ordinary 0) ordinary (ite (>= recovery 0) recovery n)))
; 3: ordinary handler outranks recovery even when recovery is lexically nearer.
(push) (assert (>= ordinary 0)) (assert (distinct target ordinary)) (check-sat) (pop)
; 4: a selected recovery requires absence of any ordinary candidate.
(push) (assert (and (< target n) (is_recovery target)))
(assert (not (no_ordinary n))) (check-sat) (pop)
; 5: panic and cancel cannot be intercepted.
(push) (assert (or (= effect 2) (= effect 3))) (assert (< target n)) (check-sat) (pop)
; 6: raise cannot be caught or trapped.
(push) (assert (= effect 1)) (assert (< target n))
(assert (distinct (frame target) 3)) (check-sat) (pop)
; 7: chosen boundary is within the original stack.
(push) (assert (not (<= 0 target n))) (check-sat) (pop)
; Phase two: cursor advances toward frozen target. Dynamic cleanup slots are
; represented by index, not source location or pointer. All actions assumed
; successful and non-reentrant; actual destructor behavior remains unproved.
(declare-const cursor Int)
(declare-const payload Int)
(declare-const done (Array Int Bool))
(define-fun cleanup_inv ((k Int) (p Int) (d (Array Int Bool))) Bool
  (and (<= 0 k target) (= p original)
       (forall ((j Int)) (= (select d j) (and (<= 0 j) (< j k) (= (frame j) 4))))))
; 8: search executes no cleanup; initialize empty completion ledger.
(push) (assert (not (cleanup_inv 0 original ((as const (Array Int Bool)) false)))) (check-sat) (pop)
(assert (cleanup_inv cursor payload done))
(define-fun active () Bool (< cursor target))
(define-fun execute_cleanup () Bool (and active (= (frame cursor) 4)))
(define-fun next_cursor () Int (ite active (+ cursor 1) cursor))
(define-fun next_payload () Int payload)
(define-fun next_done () (Array Int Bool) (ite execute_cleanup (store done cursor true) done))
; 9: arbitrary-length cleanup induction, payload and exact completed prefix.
(push) (assert (not (cleanup_inv next_cursor next_payload next_done))) (check-sat) (pop)
; 10: no duplicate cleanup execution in a linear unwind.
(push) (assert execute_cleanup) (assert (select done cursor)) (check-sat) (pop)
; 11: no cleanup at or beyond selected handler/boundary.
(push) (assert execute_cleanup) (assert (>= cursor target)) (check-sat) (pop)
; 12: completion preserves every cleanup strictly inside selected boundary.
(push) (assert (= cursor target)) (declare-const missed Int)
(assert (and (<= 0 missed) (< missed target) (= (frame missed) 4) (not (select done missed)))) (check-sat) (pop)
; 13: progress ranking decreases strictly until target.
(push) (assert active) (assert (not (< (- target next_cursor) (- target cursor)))) (check-sat) (pop)
; 14: completed state absorbs extra transition calls.
(push) (assert (= cursor target))
(assert (or execute_cleanup (distinct next_cursor cursor) (distinct next_done done) (distinct next_payload payload))) (check-sat) (pop)
; SAT controls: ordinary outranks nearer recover; recovery after absence;
; terminal panic and cleanup execution; completed state with prior cleanup.
(push) (assert (= n 2)) (assert (= effect 0)) (assert (= (frame 0) 3)) (assert (= (frame 1) 2)) (assert (= target 1)) (check-sat) (pop)
(push) (assert (= n 1)) (assert (= effect 1)) (assert (= (frame 0) 3)) (assert (= target 0)) (check-sat) (pop)
(push) (assert (= n 1)) (assert (= effect 2)) (assert (= (frame 0) 4)) (assert (= cursor 0)) (assert execute_cleanup) (check-sat) (pop)
(push) (assert (= n 1)) (assert (= effect 3)) (assert (= (frame 0) 4)) (assert (= cursor 1)) (assert (select done 0)) (check-sat) (pop)
