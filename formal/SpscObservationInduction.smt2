; Logical SPSC counters with monotone observations of remote progress.
; One producer and one consumer; atomic abstract actions, no wrapping in logical counters.
; A separate modular representation theorem is required for physical counters.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const produced Int)
(declare-const consumed Int)
(declare-const seenHead Int)
(declare-const seenTail Int)
(declare-const observed Int)
(declare-const op Int)
(define-fun inv ((p Int) (c Int) (h Int) (t Int)) Bool
  (and (>= h 0) (<= h c) (<= c t) (<= t p)
       (<= (- p h) cap)))
(assert (> cap 0))
; Base: empty queue at any nonnegative logical counter origin.
(push) (assert (>= produced 0))
(assert (not (inv produced produced produced produced))) (check-sat) (pop)
(assert (inv produced consumed seenHead seenTail))
(assert (and (<= 0 op) (<= op 4)))
; 0 enqueue, 1 dequeue, 2 acquire head, 3 acquire tail, 4 stutter.
(define-fun put () Bool (and (= op 0) (< (- produced seenHead) cap)))
(define-fun get () Bool (and (= op 1) (< consumed seenTail)))
(define-fun refreshH () Bool (and (= op 2) (<= seenHead observed) (<= observed consumed)))
(define-fun refreshT () Bool (and (= op 3) (<= seenTail observed) (<= observed produced)))
(define-fun np () Int (+ produced (ite put 1 0)))
(define-fun nc () Int (+ consumed (ite get 1 0)))
(define-fun nh () Int (ite refreshH observed seenHead))
(define-fun nt () Int (ite refreshT observed seenTail))
; Inductive preservation with arbitrary capacity and observation delay.
(push) (assert (not (inv np nc nh nt))) (check-sat) (pop)
; A stale observation can delay but cannot cause over-admission.
(push) (assert put) (assert (>= (- produced consumed) cap)) (check-sat) (pop)
; A stale observation can delay but cannot cause reading an empty queue.
(push) (assert get) (assert (= consumed produced)) (check-sat) (pop)
; Both observed distances fit within the true capacity domain.
(push) (assert (or (< (- np nh) 0) (> (- np nh) cap)
                  (< (- nt nc) 0) (> (- nt nc) cap))) (check-sat) (pop)
; Rejected or absent operations stutter exactly.
(push) (assert (not (or put get refreshH refreshT)))
(assert (or (distinct np produced) (distinct nc consumed)
            (distinct nh seenHead) (distinct nt seenTail))) (check-sat) (pop)
; Observed head/tail never regress.
(push) (assert (or (< nh seenHead) (< nt seenTail))) (check-sat) (pop)
; Safety is nonvacuous: conservative full and empty denials really can occur.
(push) (assert (= op 0)) (assert (< (- produced consumed) cap))
(assert (not put)) (check-sat) (pop)
(push) (assert (= op 1)) (assert (< consumed produced))
(assert (not get)) (check-sat) (pop)
; Fault controls: accepting an impossible future head or tail permits unsafe progress.
(push) (assert (= (- produced consumed) cap))
(assert (> observed consumed)) (assert (< (- produced observed) cap)) (check-sat) (pop)
(push) (assert (= consumed produced)) (assert (> observed produced)) (check-sat) (pop)
