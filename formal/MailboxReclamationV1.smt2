; Parametric count abstraction. Unbounded integer capacity and ticket limit.
; Does not model FIFO order, per-slot identity, memory ordering or physical reclamation.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const lim Int)
(declare-const h Int)
(declare-const t Int)
(declare-const r Int)
(declare-const w Int)
(declare-const d Int)
(declare-const c Int)
(declare-const closed Bool)
(declare-const op Int)
; 0 reserve, 1 begin, 2 finish ready, 3 finish cancelled,
; 4 revoke reserved, 5 drain ready, 6 drain cancelled, 7 close, 8 pending revoke.
(define-fun inv ((hh Int)(tt Int)(rr Int)(ww Int)(dd Int)(cc Int)) Bool
 (and (> cap 0) (>= lim 0) (<= 0 hh tt lim) (<= 0 rr) (<= 0 ww)
      (<= 0 dd) (<= 0 cc) (= (- tt hh) (+ rr ww dd cc)) (<= (- tt hh) cap)))
(assert (inv h t r w d c))
(define-fun enabled () Bool
 (or (and (= op 0) (not closed) (< t lim) (< (- t h) cap))
     (and (= op 1) (> r 0)) (and (or (= op 2) (= op 3) (= op 8)) (> w 0))
     (and (= op 4) (> r 0)) (and (= op 5) (> d 0)) (and (= op 6) (> c 0)) (= op 7)))
(define-fun hn () Int (+ h (ite (or (= op 5) (= op 6)) 1 0)))
(define-fun tn () Int (+ t (ite (= op 0) 1 0)))
(define-fun rn () Int (+ r (ite (= op 0) 1 0) (ite (or (= op 1) (= op 4)) (- 1) 0)))
(define-fun wn () Int (+ w (ite (= op 1) 1 0) (ite (or (= op 2) (= op 3)) (- 1) 0)))
(define-fun dn () Int (+ d (ite (= op 2) 1 0) (ite (= op 5) (- 1) 0)))
(define-fun cn () Int (+ c (ite (or (= op 3) (= op 4)) 1 0) (ite (= op 6) (- 1) 0)))
(define-fun debt () Int (+ (- t h) r w))
(define-fun debt-next () Int (+ (- tn hn) rn wn))
; 1 induction
(push) (assert enabled) (assert (not (inv hn tn rn wn dn cn))) (check-sat) (pop)
; 2 no new admissions after close
(push) (assert enabled) (assert closed) (assert (> tn t)) (check-sat) (pop)
; 3 no new admissions after exhaustion
(push) (assert enabled) (assert (= t lim)) (assert (> tn t)) (check-sat) (pop)
; 4 no drain when only live writers/reservations exist
(push) (assert enabled) (assert (= (+ d c) 0)) (assert (> hn h)) (check-sat) (pop)
; 5 pending revoke cannot release writer ownership or advance head
(push) (assert enabled) (assert (= op 8)) (assert (or (< wn w) (> hn h))) (check-sat) (pop)
; 6 closed settlement decreases rank, conditional on actual eligible progress
(push) (assert enabled) (assert closed) (assert (or (= op 2) (= op 3) (= op 4) (= op 5) (= op 6))) (assert (not (= debt-next (- debt 1)))) (check-sat) (pop)
; 7 every closed step non-increasing rank
(push) (assert enabled) (assert closed) (assert (> debt-next debt)) (check-sat) (pop)
; 8 negative control: admission without capacity guard breaks invariant
(push) (assert (= (- t h) cap)) (assert (< t lim)) (assert (= op 0)) (assert (not (inv hn tn rn wn dn cn))) (check-sat) (pop)
; 9 negative control: premature writer reclamation changes writer ownership
(push) (assert (= op 8)) (assert (> w 0)) (assert (< (- w 1) w)) (check-sat) (pop)
; 10 negative control: no exhaustion guard permits limit violation
(push) (assert (= t lim)) (assert (< (- t h) cap)) (assert (= op 0)) (assert (> tn lim)) (check-sat) (pop)
