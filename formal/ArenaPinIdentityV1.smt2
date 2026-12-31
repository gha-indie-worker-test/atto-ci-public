; Parametric pin table, pointwise array induction; serialized control transitions.
; Counts are an abstraction: zero implies no live entry; not a cardinality proof.
(set-logic QF_AUFLIA)
(declare-const cap Int)
(declare-const maxe Int)
(declare-const maxs Int)
(declare-const e Int)
(declare-const n Int)
(declare-const count Int)
(declare-const life Int)
(declare-const live (Array Int Bool))
(declare-const serial (Array Int Int))
(declare-const i Int)
(declare-const j Int)
(declare-const k Int)
(declare-const te Int)
(declare-const ts Int)
(declare-const op Int)
; op: acquire=0 release=1 close=2 retire=3 reopen=4
; life: open=0 closing=1 retired=2 sealed=3
(define-fun valid ((x Int)) Bool (and (<= 0 x) (< x cap)))
(define-fun bounds ((ee Int)(nn Int)(cc Int)(ll Int)) Bool
 (and (<= 0 ee maxe) (<= 0 nn maxs) (<= 0 cc cap) (<= 0 ll 3)
      (=> (>= ll 2) (= cc 0)) (=> (= ll 3) (= ee maxe))))
(define-fun entry ((l (Array Int Bool))(s (Array Int Int))(nn Int)(cc Int)(x Int)) Bool
 (=> (select l x) (and (> cc 0) (<= 0 (select s x)) (< (select s x) nn))))
(define-fun pair ((l (Array Int Bool))(s (Array Int Int))(cc Int)(x Int)(y Int)) Bool
 (=> (and (not (= x y)) (select l x) (select l y)) (and (>= cc 2) (not (= (select s x) (select s y))))))
(assert (and (> cap 0) (>= maxe 0) (>= maxs 0) (valid i) (valid j) (valid k)))
(assert (bounds e n count life))
(assert (entry live serial n count i))
(assert (entry live serial n count j))
(assert (entry live serial n count k))
(assert (pair live serial count i j))
(assert (pair live serial count i k))
(assert (pair live serial count j k))
(define-fun exact () Bool (and (= te e) (= ts (select serial j)) (select live j)))
(define-fun enabled () Bool
 (or (and (= op 0) (= life 0) (< n maxs) (< count cap) (not (select live j)))
     (and (= op 1) exact) (and (= op 2) (= life 0))
     (and (= op 3) (= life 1) (= count 0))
     (and (= op 4) (= life 2) (< e maxe))))
(define-fun en () Int (+ e (ite (= op 4) 1 0)))
(define-fun nn () Int (ite (= op 4) 0 (+ n (ite (= op 0) 1 0))))
(define-fun cn () Int (+ count (ite (= op 0) 1 (ite (= op 1) (- 1) 0))))
(define-fun ln () Int (ite (= op 2) 1 (ite (= op 3) (ite (= e maxe) 3 2) (ite (= op 4) 0 life))))
(define-fun lv () (Array Int Bool) (ite (= op 0) (store live j true) (ite (= op 1) (store live j false) live)))
(define-fun sn () (Array Int Int) (ite (= op 0) (store serial j n) serial))
; 1 counters and terminal epoch invariant
(push) (assert enabled) (assert (not (bounds en nn cn ln))) (check-sat) (pop)
; 2 live-entry serial bound and nonzero pin count
(push) (assert enabled) (assert (not (entry lv sn nn cn i))) (check-sat) (pop)
; 3 distinct live serials, separate from count>=2 preservation
(push) (assert enabled) (assert (not (= i k))) (assert (select lv i)) (assert (select lv k)) (assert (= (select sn i) (select sn k))) (check-sat) (pop)
; 4 release denies wrong epoch or serial
(push) (assert enabled) (assert (= op 1)) (assert (or (not (= te e)) (not (= ts (select serial j))))) (check-sat) (pop)
; 5 release cannot affect other slots
(push) (assert enabled) (assert (= op 1)) (assert (not (= i j))) (assert (not (= (select lv i) (select live i)))) (check-sat) (pop)
; 6 no retire with any live pin
(push) (assert enabled) (assert (= op 3)) (assert (select live i)) (check-sat) (pop)
; 7 no acquire outside open or after serial exhaustion
(push) (assert enabled) (assert (= op 0)) (assert (or (not (= life 0)) (= n maxs))) (check-sat) (pop)
; 8 reopen changes epoch and has no live entries
(push) (assert enabled) (assert (= op 4)) (assert (or (<= en e) (select lv i))) (check-sat) (pop)
; 9 sealed state has no enabled transition
(push) (assert enabled) (assert (= life 3)) (check-sat) (pop)
; 10 negative: ignore epoch on release
(push) (assert (= op 1)) (assert (select live j)) (assert (= ts (select serial j))) (assert (not (= te e))) (check-sat) (pop)
; 11 negative: ignore pins at retirement
(push) (assert (= life 1)) (assert (select live i)) (assert (> count 0)) (check-sat) (pop)
; 12 negative: reset serial within a live epoch
(push) (assert (select live i)) (assert (= (select serial i) 0)) (assert (not (select live j))) (assert (not (= i j))) (check-sat) (pop)
