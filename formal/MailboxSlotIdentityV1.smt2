; Eight physical slots, arbitrary nonnegative logical tickets and terminal limit.
; Pointwise inductive obligations: assume invariant at arbitrary witness and touched slot.
; Serialized transition model only; no memory ordering or physical lifetime proof.
(set-logic QF_AUFLIA)
(set-option :timeout 10000)
(declare-const h Int)
(declare-const t Int)
(declare-const lim Int)
(declare-const closed Bool)
(declare-const phase (Array Int Int))
(declare-const ticket (Array Int Int))
(declare-const owner (Array Int Int))
(declare-const pending (Array Int Bool))
(declare-const has-value Bool)
(declare-const a Int)
(declare-const p Int)
(declare-const op Int)
(declare-const i Int)
(declare-const k Int)
; phase: 0 free, 1 reserved, 2 writing, 3 ready, 4 cancelled.
; op: 0 reserve, 1 begin, 2 revoke, 3 finish, 4 drain, 5 close.
(define-fun bounds ((hh Int)(tt Int)) Bool (and (<= 0 hh tt lim) (<= (- tt hh) 8)))
(define-fun slot ((x Int)) Int (mod x 8))
(define-fun at ((ph (Array Int Int))(tk (Array Int Int))(pd (Array Int Bool))(hh Int)(tt Int)(idx Int)) Bool
 (let ((v (select ph idx))(u (select tk idx)))
  (and (<= 0 v 4) (=> (select pd idx) (= v 2))
       (=> (not (= v 0)) (and (<= hh u) (< u tt) (= (slot u) idx))))))
(define-fun live ((ph (Array Int Int))(tk (Array Int Int))(hh Int)(tt Int)(x Int)) Bool
 (=> (and (<= hh x) (< x tt)) (and (not (= (select ph (slot x)) 0)) (= (select tk (slot x)) x))))
(define-fun j () Int (slot (ite (= op 0) t (ite (= op 4) h a))))
(define-fun v () Int (select phase j))
(define-fun exact () Bool (and (not (= v 0)) (= (select ticket j) a) (= (select owner j) p)))
(define-fun enabled () Bool
 (or (and (= op 0) (not closed) (< t lim) (< (- t h) 8) (= v 0))
     (and (= op 1) exact (= v 1))
     (and (= op 2) exact (or (= v 1) (= v 2)))
     (and (= op 3) exact (= v 2))
     (and (= op 4) (< h t) (= (select ticket j) h) (or (= v 3) (= v 4)))
     (= op 5)))
(define-fun hn () Int (+ h (ite (= op 4) 1 0)))
(define-fun tn () Int (+ t (ite (= op 0) 1 0)))
(define-fun vn () Int (ite (= op 0) 1 (ite (= op 1) 2 (ite (= op 2) (ite (= v 1) 4 2) (ite (= op 3) (ite (or (select pending j) (not has-value)) 4 3) (ite (= op 4) 0 v))))))
(define-fun phn () (Array Int Int) (store phase j vn))
(define-fun tkn () (Array Int Int) (ite (= op 0) (store ticket j t) ticket))
(define-fun own () (Array Int Int) (ite (= op 0) (store owner j p) owner))
(define-fun pdn () (Array Int Bool) (ite (= op 5) pending (store pending j (and (= op 2) (= v 2)))))
(assert (bounds h t))
(assert (and (<= 0 i) (< i 8)))
(assert (at phase ticket pending h t i))
(assert (at phase ticket pending h t j))
(assert (live phase ticket h t k))
; 1 counter/capacity induction
(push) (assert enabled) (assert (not (bounds hn tn))) (check-sat) (pop)
; 2 physical slot induction for arbitrary i
(push) (assert enabled) (assert (not (at phn tkn pdn hn tn i))) (check-sat) (pop)
; 3 every live ticket still has its exact physical slot
(push) (assert enabled) (assert (not (live phn tkn hn tn k))) (check-sat) (pop)
; 4 wrong ticket or owner cannot begin/revoke/finish
(push) (assert enabled) (assert (or (= op 1) (= op 2) (= op 3))) (assert (or (not (= (select ticket j) a)) (not (= (select owner j) p)))) (check-sat) (pop)
; 5 active writer cannot be drained or overwritten by reservation
(push) (assert enabled) (assert (= v 2)) (assert (or (= op 0) (= op 4))) (check-sat) (pop)
; 6 active writer revocation retains identity and writing phase
(push) (assert enabled) (assert (= op 2)) (assert (= v 2)) (assert (or (not (= (select phn j) 2)) (not (= (select tkn j) a)) (not (= (select own j) p)) (not (select pdn j)))) (check-sat) (pop)
; 7 pending writer acknowledgement cannot publish
(push) (assert enabled) (assert (= op 3)) (assert (select pending j)) (assert (not (= (select phn j) 4))) (check-sat) (pop)
; 8 no drain of later tickets; exact head only
(push) (assert enabled) (assert (= op 4)) (assert (not (= (select ticket j) h))) (check-sat) (pop)
; 9 ring mapping injective within live window
(push) (declare-const x Int) (declare-const y Int) (assert (and (<= h x) (< x y t) (= (slot x) (slot y)))) (check-sat) (pop)
; Empty writer settlement cancels, even without revocation.
(push) (assert enabled) (assert (= op 3)) (assert (not has-value)) (assert (not (= (select phn j) 4))) (check-sat) (pop)
; Unrevoked writer with a staged value publishes exactly once.
(push) (assert enabled) (assert (= op 3)) (assert has-value) (assert (not (select pending j))) (assert (not (= (select phn j) 3))) (check-sat) (pop)
; Pending metadata is cleared at terminal settlement, not just drain.
(push) (assert enabled) (assert (= op 3)) (assert (select pdn j)) (check-sat) (pop)
; 10 negative control: omit owner check, foreign writer begins
(push) (assert (= op 1)) (assert (= v 1)) (assert (= (select ticket j) a)) (assert (not (= (select owner j) p))) (check-sat) (pop)
; 11 negative control: immediate active-writer cancel admits reclamation
(push) (assert (= op 2)) (assert exact) (assert (= v 2)) (assert (= (select (store phase j 4) j) 4)) (check-sat) (pop)
; 12 negative control: capacity guard omitted permits modulo alias
(push) (assert (= (- t h) 8)) (assert (< t lim)) (assert (= (slot t) (slot h))) (check-sat) (pop)
; Negative control: ignoring absence of a staged value would publish an empty writer.
(push) (assert enabled) (assert (= op 3)) (assert (not has-value)) (assert (not (select pending j))) (assert (= (ite (select pending j) 4 3) 3)) (check-sat) (pop)
; Negative control: retaining pending after finish violates the slot invariant.
(push) (assert enabled) (assert (= op 3)) (assert (select pending j)) (assert (not (at phn tkn pending hn tn j))) (check-sat) (pop)
