; Abstract serialized retirement product. No production or physical-join refinement claim.
; p = outstanding pooled settlements, l = live physical receipts, c = cancelled debt.
; q = sticky quarantine, s = sealed, r = retired. Counts are unbounded mathematical integers.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const p Int)
(declare-const l Int)
(declare-const c Int)
(declare-const q Bool)
(declare-const s Bool)
(declare-const r Bool)
(declare-const op Int)
(assert (> cap 0))
(define-fun inv ((p Int) (l Int) (c Int) (q Bool) (s Bool) (r Bool)) Bool
  (and (<= 0 p cap) (<= 0 l) (<= 0 c) (<= (+ l c) cap)
       (=> q (and s (not r)))
       (=> r (and s (not q) (= p 0) (= l 0) (= c 0)))))
; Events: 0 seal, 1 enroll pooled, 2 enroll physical, 3 settle pooled,
; 4 cancel live, 5 settle live, 6 settle cancelled, 7 quarantine, 8 retire.
(define-fun admit-p () Bool (and (= op 1) (not s) (not q) (not r) (< p cap)))
(define-fun admit-l () Bool (and (= op 2) (not s) (not q) (not r) (< (+ l c) cap)))
(define-fun settle-p () Bool (and (= op 3) (> p 0) (not r)))
(define-fun cancel () Bool (and (= op 4) (> l 0) (not q) (not r)))
(define-fun settle-l () Bool (and (= op 5) (> l 0) (not q) (not r)))
(define-fun settle-c () Bool (and (= op 6) (> c 0) (not q) (not r)))
(define-fun quarantine () Bool (and (= op 7) (> (+ l c) 0) (not r)))
(define-fun retire () Bool (and (= op 8) s (not q) (= p 0) (= l 0) (= c 0)))
(define-fun np () Int (+ p (ite admit-p 1 0) (- (ite settle-p 1 0))))
(define-fun nl () Int (+ l (ite admit-l 1 0) (- (ite cancel 1 0)) (- (ite settle-l 1 0))))
(define-fun nc () Int (+ c (ite cancel 1 0) (- (ite settle-c 1 0))))
(define-fun nq () Bool (or q quarantine))
(define-fun ns () Bool (or s (= op 0) quarantine))
(define-fun nr () Bool (or r retire))
; Initial validity.
(push)(assert (not (inv 0 0 0 false false false)))(check-sat)(pop)
(assert (inv p l c q s r))
; Inductive preservation across all operations including unknown/no-op.
(push)(assert (not (inv np nl nc nq ns nr)))(check-sat)(pop)
; Seal is sticky and prohibits further admission.
(push)(assert s)(assert (or (not ns) admit-p admit-l))(check-sat)(pop)
; Cancellation moves, rather than discharges, physical debt.
(push)(assert cancel)(assert (distinct (+ nl nc) (+ l c)))(check-sat)(pop)
; A pooled completion cannot discharge physical debt.
(push)(assert settle-p)(assert (distinct (+ nl nc) (+ l c)))(check-sat)(pop)
; A physical completion cannot discharge pooled debt.
(push)(assert (or settle-l settle-c))(assert (distinct np p))(check-sat)(pop)
; Quarantine is sticky and prevents retirement.
(push)(assert q)(assert (or (not nq) nr))(check-sat)(pop)
; A retired state cannot be reopened.
(push)(assert r)(assert (or (not nr) (not ns) (distinct np p) (distinct nl l) (distinct nc c)))(check-sat)(pop)
; Positive reachability: sealed and drained may retire.
(push)(assert s)(assert (not q))(assert (not r))(assert (= p 0))(assert (= l 0))(assert (= c 0))(assert (= op 8))(assert nr)(check-sat)(pop)
; Negative controls: incorrect guards admit retirement with debt or quarantine.
(push)(assert s)(assert (not q))(assert (= p 0))(assert (> (+ l c) 0))(assert (not retire))(check-sat)(pop)
(push)(assert s)(assert (not q))(assert (> p 0))(assert (= l 0))(assert (= c 0))(assert (not retire))(check-sat)(pop)
(push)(assert q)(assert s)(assert (= p 0))(assert (= l 0))(assert (= c 0))(assert (not retire))(check-sat)(pop)
