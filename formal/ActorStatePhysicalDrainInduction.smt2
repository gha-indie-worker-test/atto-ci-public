; HOST_ONLY: arbitrary finite concurrent turn population; atomic transitions.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const g Int)
(declare-const limit Int)
(declare-const drain Bool)
(declare-const r Int) ; running without loan
(declare-const rr Int) ; running read
(declare-const rw Int) ; running write
(declare-const s Int) ; suspended
(declare-const c Int) ; cancelling without loan
(declare-const cr Int) ; cancelling read
(declare-const cw Int) ; cancelling write
(declare-const op Int)
(define-fun active () Int (+ r rr rw s c cr cw))
(define-fun inv ((G Int) (D Bool) (R Int) (RR Int) (RW Int) (S Int) (C Int) (CR Int) (CW Int)) Bool
 (and (<= 1 G limit) (<= 0 R) (<= 0 RR) (<= 0 RW) (<= 0 S) (<= 0 C) (<= 0 CR) (<= 0 CW)
      (<= (+ R RR RW S C CR CW) N) (<= (+ RW CW) 1)
      (=> (> (+ RW CW) 0) (= (+ RR CR) 0))
      (=> D (= (+ R RR RW S) 0))))
; enter, read, write, release-read/write, suspend/resume, cancel four modes,
; unwind three modes, finish, STOP, restart, release cancelling read/write.
(define-fun enabled () Bool
 (or (and (= op 0) (not drain) (< active N))
     (and (= op 1) (not drain) (> r 0) (= (+ rw cw) 0))
     (and (= op 2) (not drain) (> r 0) (= (+ rr rw cr cw) 0))
     (and (= op 3) (> rr 0)) (and (= op 4) (> rw 0))
     (and (= op 5) (not drain) (> r 0)) (and (= op 6) (not drain) (> s 0))
     (and (= op 7) (> r 0)) (and (= op 8) (> rr 0)) (and (= op 9) (> rw 0)) (and (= op 10) (> s 0))
     (and (= op 11) (> c 0)) (and (= op 12) (> cr 0)) (and (= op 13) (> cw 0))
     (and (= op 14) (> r 0)) (and (= op 15) (not drain))
     (and (= op 16) drain (= active 0) (< g limit))
     (and (= op 17) (> cr 0)) (and (= op 18) (> cw 0))))
(define-fun r2 () Int (ite (= op 15) 0 (+ r (ite (or (= op 0) (= op 3) (= op 4) (= op 6)) 1 0) (- (ite (or (= op 1) (= op 2) (= op 5) (= op 7) (= op 14)) 1 0)))))
(define-fun rr2 () Int (ite (= op 15) 0 (+ rr (ite (= op 1) 1 0) (- (ite (or (= op 3) (= op 8)) 1 0)))))
(define-fun rw2 () Int (ite (= op 15) 0 (+ rw (ite (= op 2) 1 0) (- (ite (or (= op 4) (= op 9)) 1 0)))))
(define-fun s2 () Int (ite (= op 15) 0 (+ s (ite (= op 5) 1 0) (- (ite (or (= op 6) (= op 10)) 1 0)))))
(define-fun c2 () Int (+ c (ite (= op 15) (+ r s) 0) (ite (or (= op 7) (= op 10) (= op 17) (= op 18)) 1 0) (- (ite (= op 11) 1 0))))
(define-fun cr2 () Int (+ cr (ite (= op 15) rr 0) (ite (= op 8) 1 0) (- (ite (or (= op 12) (= op 17)) 1 0))))
(define-fun cw2 () Int (+ cw (ite (= op 15) rw 0) (ite (= op 9) 1 0) (- (ite (or (= op 13) (= op 18)) 1 0))))
(define-fun g2 () Int (+ g (ite (= op 16) 1 0)))
(define-fun d2 () Bool (ite (= op 15) true (ite (= op 16) false drain)))
(define-fun before () Bool (inv g drain r rr rw s c cr cw))
(define-fun after () Bool (inv g2 d2 r2 rr2 rw2 s2 c2 cr2 cw2))
; Base and arbitrary population inductive preservation.
(push) (assert (>= N 0)) (assert (>= limit 1)) (assert (not (inv 1 false 0 0 0 0 0 0 0))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not after)) (check-sat) (pop)
; STOP/cancel preserves physical loans, restart is quiescent and monotone.
(push) (assert before) (assert enabled) (assert (or (= op 7) (= op 8) (= op 9) (= op 10) (= op 15))) (assert (or (not (= (+ rr cr) (+ rr2 cr2))) (not (= (+ rw cw) (+ rw2 cw2))))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 16)) (assert (or (not (= active 0)) (not (= g2 (+ g 1))) d2)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= g limit)) (assert (> g2 g)) (check-sat) (pop)
; No new admission during drain, no write when any other loan is live.
(push) (assert before) (assert enabled) (assert drain) (assert (or (= op 0) (= op 1) (= op 2) (= op 5) (= op 6))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (assert (> (+ rr rw cr cw) 0)) (check-sat) (pop)
; Each transition enabled in some legal state, including large populations.
(push) (assert before) (assert enabled) (assert (= op 15)) (assert (> rr 1000000)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 16)) (check-sat) (pop)
; Counterexamples for early restart, early physical refund, and writer overlap.
(push) (assert before) (assert drain) (assert (> active 0)) (assert (< g limit)) (check-sat) (pop)
(push) (assert before) (assert (= op 8)) (assert enabled) (assert (> rr 0)) (assert (not (= (+ rr cr) (+ rr2 cr)))) (check-sat) (pop)
(push) (assert before) (assert (not drain)) (assert (> r 0)) (assert (> (+ rr cr) 0)) (assert (= (+ rw cw) 0)) (assert (not (inv g drain (- r 1) rr (+ rw 1) s c cr cw))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 0)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 1)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 3)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 4)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 5)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 6)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 7)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 8)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 9)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 10)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 11)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 12)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 13)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 14)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 15)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 16)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 17)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 18)) (check-sat) (pop)
