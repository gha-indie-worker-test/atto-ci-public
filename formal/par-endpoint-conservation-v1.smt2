; Abstract unary FileSession, not a compiler or runtime implementation.
; phase: 0 ready, 1 prepared, 2 admitted, 3 committed, 4 done, 5 aborted.
; state: 0 Unopened, 1 Opened, 2 Closed.
; h/p/d/f: owned handle, pending obligation, completed, failed.
(set-logic ALL)
(declare-datatype S ((st (phase Int) (q Int) (target Int) (h Int) (p Int) (d Int) (f Int) (commits Int) (replies Int))))
(define-fun legal ((a Int) (b Int)) Bool
  (or (and (= a 0) (= b 1)) (and (= a 1) (or (= b 1) (= b 2)))))
(define-fun inv ((s S)) Bool
  (and (<= 0 (phase s)) (<= (phase s) 5) (<= 0 (q s)) (<= (q s) 2)
       (= (h s) (ite (= (phase s) 0) 1 0))
       (= (p s) (ite (and (<= 1 (phase s)) (<= (phase s) 3)) 1 0))
       (= (d s) (ite (= (phase s) 4) 1 0))
       (= (f s) (ite (= (phase s) 5) 1 0))
       (<= 0 (replies s))
       (<= (replies s) (commits s)) (<= (commits s) (+ (replies s) 1))
       (=> (= (phase s) 3) (= (commits s) (+ (replies s) 1)))
       (=> (and (distinct (phase s) 3) (distinct (phase s) 5)) (= (commits s) (replies s)))
       (=> (or (= (phase s) 1) (= (phase s) 2)) (legal (q s) (target s)))
       (=> (= (phase s) 3) (and (= (q s) (target s)) (<= 1 (q s))))
       (=> (or (= (phase s) 0) (= (phase s) 4) (= (phase s) 5)) (= (q s) (target s)))
       (=> (= (phase s) 4) (= (q s) 2))))
(define-fun initial () S (st 0 0 0 1 0 0 0 0 0))
; op: prepare=0, admit=1, commit=2, reply=3, reject=4, abort=5, finish=6.
(define-fun step ((s S) (t S) (op Int) (dst Int)) Bool
  (or
    (and (= op 0) (= (phase s) 0) (legal (q s) dst)
         (= t (st 1 (q s) dst 0 1 0 0 (commits s) (replies s))))
    (and (= op 1) (= (phase s) 1)
         (= t (st 2 (q s) (target s) 0 1 0 0 (commits s) (replies s))))
    (and (= op 2) (= (phase s) 2)
         (= t (st 3 (target s) (target s) 0 1 0 0 (+ (commits s) 1) (replies s))))
    (and (= op 3) (= (phase s) 3)
         (= t (st 0 (q s) (q s) 1 0 0 0 (commits s) (+ (replies s) 1))))
    (and (= op 4) (= (phase s) 1)
         (= t (st 0 (q s) (q s) 1 0 0 0 (commits s) (replies s))))
    (and (= op 5) (<= 0 (phase s)) (<= (phase s) 3)
         (= t (st 5 (q s) (q s) 0 0 0 1 (commits s) (replies s))))
    (and (= op 6) (= (phase s) 0) (= (q s) 2)
         (= t (st 4 2 2 0 0 1 0 (commits s) (replies s))))))
(declare-const s S)
(declare-const t S)
(declare-const op Int)
(declare-const dst Int)
; Nine UNSAT checks, including inductiveness over unbounded integer counters.
(push)(assert (not (inv initial)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t op dst) (not (inv t))))(check-sat)(pop)
(push)(assert (and (inv s) (distinct (+ (h s) (p s) (d s) (f s)) 1)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t op dst) (= (h s) 0) (= (h t) 1) (distinct op 3) (distinct op 4)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 3 dst) (or (distinct (phase s) 3) (distinct (commits s) (+ (replies s) 1)))))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 4 dst) (or (distinct (phase s) 1) (distinct (q s) (q t)))))(check-sat)(pop)
(push)(assert (and (inv s) (step s t op dst) (or (= (phase s) 4) (= (phase s) 5))))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 6 dst) (distinct (q s) 2)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t op dst) (distinct (q s) (q t)) (distinct op 2)))(check-sat)(pop)
; Five SAT controls: legitimate prepare, commit, rejection, committed abort, and finish.
(push)(assert (step initial t 0 1))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 2 dst)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 4 dst)))(check-sat)(pop)
(push)(assert (and (inv s) (= (phase s) 3) (step s t 5 dst)))(check-sat)(pop)
(push)(assert (and (inv s) (step s t 6 dst)))(check-sat)(pop)
; Two SAT mutant witnesses: duplicating the pending handle, premature reply.
(push)(assert (and (inv s) (= (phase s) 2) (= t (st 2 (q s) (target s) 1 1 0 0 (commits s) (replies s))) (not (inv t))))(check-sat)(pop)
(push)(assert (and (inv s) (= (phase s) 2) (= t (st 0 (q s) (q s) 1 0 0 0 (commits s) (+ (replies s) 1))) (not (inv t))))(check-sat)(pop)
