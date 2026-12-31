; Candidate reservation-based cancellation, one allocation, distinct actors.
; Serialized transitions, authentic receipt, fixed allocation size; no actual allocator proof.
(set-logic QF_LIA)
(declare-const p Int) ; 0 sender-local, 1 queued, 2 receiver-local
(declare-const e Int)
(declare-const receipt Int)
(declare-const op Int) ; send, cancel, deliver, sender allocate, receiver allocate, close
(declare-const closed Bool)
(declare-const auth Bool)
(declare-const n Int)
(declare-const s Int)
(declare-const r Int)
(declare-const sc Int)
(declare-const rc Int)
(declare-const cap Int)
(declare-const delta Int)
(define-fun mx () Int 9223372036854775807)
(define-fun sq ((q Int) (x Int)) Int (+ x (ite (= q 2) 0 n)))
(define-fun rq ((q Int) (y Int)) Int (+ y (ite (= q 0) 0 n)))
(define-fun physical ((x Int) (y Int)) Int (+ x y n))
(define-fun inv ((q Int) (v Int) (x Int) (y Int)) Bool
 (and (<= 0 q) (<= q 2) (<= 0 v) (<= v mx) (=> (distinct q 0) (> v 0))
      (<= 0 x) (<= 0 y) (<= (sq q x) sc) (<= (rq q y) rc) (<= (physical x y) cap)))
(assert (and (<= 1 n) (<= n mx) (<= 0 sc) (<= sc cap) (<= 0 rc) (<= rc cap)
 (<= cap mx) (<= 1 delta) (<= delta mx) (<= 0 op) (<= op 5) (inv p e s r)))
(define-fun send () Bool (and (= op 0) (= p 0) (not closed) auth (< e mx) (<= n (- rc r))))
(define-fun settle () Bool (and (= p 1) auth (= receipt e)))
(define-fun cancel () Bool (and (= op 1) settle))
(define-fun deliver () Bool (and (= op 2) settle))
(define-fun sa () Bool (and (= op 3) auth (<= delta (- sc (sq p s))) (<= delta (- cap (physical s r)))))
(define-fun ra () Bool (and (= op 4) auth (not closed) (<= delta (- rc (rq p r))) (<= delta (- cap (physical s r)))))
(define-fun close () Bool (and (= op 5) auth (not closed)))
(define-fun accepted () Bool (or send cancel deliver sa ra close))
(define-fun np () Int (ite send 1 (ite cancel 0 (ite deliver 2 p))))
(define-fun ne () Int (ite send (+ e 1) e))
(define-fun ns () Int (ite sa (+ s delta) s))
(define-fun nr () Int (ite ra (+ r delta) r))
(define-fun nc () Bool (or closed close))
; 1 invariant induction
(push)(assert (not (inv np ne ns nr)))(check-sat)(pop)
; 2 refund reservation always covers a valid queued cancel
(push)(assert cancel)(assert (> (+ s n) sc))(check-sat)(pop)
; 3 physical charge counts allocation once; only fresh allocation increases it
(push)(assert (distinct (physical ns nr) (+ (physical s r) (ite (or sa ra) delta 0))))(check-sat)(pop)
; 4 reject is stutter
(push)(assert (not accepted))(assert (or (distinct p np) (distinct e ne) (distinct s ns) (distinct r nr) (distinct closed nc)))(check-sat)(pop)
; 5 stale receipt never settles
(push)(assert (< receipt e))(assert (or cancel deliver))(check-sat)(pop)
; 6 send at full global cap is allowed when otherwise eligible; no new charge
(push)(assert send)(assert (= (physical s r) cap))(assert (distinct (physical ns nr) cap))(check-sat)(pop)
; 7 delivering releases exactly the sender refund capacity
(push)(assert deliver)(assert (distinct (- (sq p s) (sq np ns)) n))(check-sat)(pop)
; 8 cancelling releases exactly the receiver reservation
(push)(assert cancel)(assert (distinct (- (rq p r) (rq np nr)) n))(check-sat)(pop)
; 9 closed is monotone and blocks admission
(push)(assert closed)(assert (or send (not nc)))(check-sat)(pop)
; 10 no wrap
(push)(assert (or (< ne e) (> ne mx)))(check-sat)(pop)
; 11 mutant: omit sender reservation from allocation admission while queued
(push)(assert (= p 1))(assert (= op 3))(assert auth)(assert (<= delta (- sc s)))(assert (<= delta (- cap (physical s r))))(assert (> (+ s delta n) sc))(check-sat)(pop)
; 12 mutant: double-charge physical quota for queued allocation
(push)(assert send)(assert (= (physical s r) cap))(assert (> (+ (physical s r) n) cap))(check-sat)(pop)
; 13 mutant: accept stale receipt
(push)(assert (= op 1))(assert (= p 1))(assert auth)(assert (< receipt e))(check-sat)(pop)
; 14-16 reachable full-runtime send, cancel at full sender cap, closed drain
(push)(assert send)(assert (= (physical s r) cap))(check-sat)(pop)
(push)(assert cancel)(assert (= (sq p s) sc))(check-sat)(pop)
(push)(assert closed)(assert deliver)(check-sat)(pop)
