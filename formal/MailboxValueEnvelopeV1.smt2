; Abstract one-slot metadata ownership under the mailbox lock.
; No C# implementation refinement, GC allocation, or weak-memory theorem.
(set-logic QF_LIA)
; Locations: default/staged/queued/delivered/released = 0/1/2/3/4.
; Kind: none/managed/native/control = 0/1/2/3.
(declare-const loc Int)
(declare-const kind Int)
(declare-const op Int)
(declare-const staged-kind Int)
(define-fun valid ((l Int)(k Int)) Bool
  (and (<= 0 l 4) (<= 0 k 3)
       (=> (= l 0) (= k 0))
       (=> (and (<= 1 l 3)) (<= 1 k 3))
       (=> (= l 4) (= k 0))
       (=> (= l 3) (<= 1 k 2))))
(assert (valid loc kind))
(assert (<= 1 staged-kind 3))
; stage DATA/control, publish, rollback, receive DATA, consume control, discard.
(define-fun enabled () Bool
  (or (and (= op 0) (= loc 0))
      (and (= op 1) (= loc 1))
      (and (= op 2) (= loc 1))
      (and (= op 3) (= loc 2) (<= 1 kind 2))
      (and (= op 4) (= loc 2) (= kind 3))
      (and (= op 5) (= loc 2))))
(define-fun next-loc () Int
  (ite enabled (ite (= op 0) 1 (ite (= op 1) 2 (ite (= op 3) 3 4))) loc))
; Native lease is consumed on receive, producing an independent managed copy.
(define-fun next-kind () Int
  (ite enabled (ite (= op 0) staged-kind (ite (= op 1) kind (ite (= op 3) 1 0))) kind))
(define-fun lease-live ((l Int)(k Int)) Int (ite (and (<= 1 l 2) (= k 2)) 1 0))
(define-fun released-now () Int
  (ite (and enabled (= kind 2) (or (= op 2) (= op 3) (= op 5))) 1 0))
; 1-7: validity, neutral denial, no default publication, control separation,
; exact lease release, terminal no-op, native delivery becomes managed.
(push) (assert (not (valid next-loc next-kind))) (check-sat) (pop)
(push) (assert (not enabled)) (assert (or (distinct next-loc loc) (distinct next-kind kind))) (check-sat) (pop)
(push) (assert (= loc 0)) (assert (= op 1)) (assert (= next-loc 2)) (check-sat) (pop)
(push) (assert (= kind 3)) (assert (= op 3)) (assert (= next-loc 3)) (check-sat) (pop)
(push) (assert (distinct (+ (lease-live next-loc next-kind) released-now)
  (+ (lease-live loc kind) (ite (and enabled (= op 0) (= staged-kind 2)) 1 0)))) (check-sat) (pop)
(push) (assert (= loc 4)) (assert (or enabled (distinct released-now 0))) (check-sat) (pop)
(push) (assert (= loc 2)) (assert (= kind 2)) (assert (= op 3))
  (assert (or (distinct next-kind 1) (distinct released-now 1))) (check-sat) (pop)
; Witnesses: normal native rollback, receive, and control consumption.
(push) (assert (= loc 1)) (assert (= kind 2)) (assert (= op 2)) (assert (= released-now 1)) (check-sat) (pop)
(push) (assert (= loc 2)) (assert (= kind 2)) (assert (= op 3)) (assert (= next-kind 1)) (check-sat) (pop)
(push) (assert (= loc 2)) (assert (= kind 3)) (assert (= op 4)) (assert (= next-loc 4)) (check-sat) (pop)
; Mutant witnesses: publishing default, failing to refund rollback, consuming control as DATA.
(push) (assert (= loc 0)) (assert (= op 1)) (assert (not (valid 2 kind))) (check-sat) (pop)
(push) (assert (= loc 1)) (assert (= kind 2)) (assert (= op 2))
  (assert (distinct (lease-live next-loc next-kind) (lease-live loc kind))) (check-sat) (pop)
(push) (assert (= loc 2)) (assert (= kind 3)) (assert (= op 3)) (assert (not (valid 3 kind))) (check-sat) (pop)
