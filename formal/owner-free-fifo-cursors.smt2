; Arbitrary positive integer capacity. Cursor arithmetic only; no array-content proof.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const h Int)
(declare-const t Int)
(declare-const c Int)
(define-fun wrap ((x Int)) Int (ite (< x N) x (- x N)))
(define-fun inv ((H Int) (T Int) (C Int)) Bool
  (and (> N 0) (<= 0 H) (< H N) (<= 0 T) (< T N)
       (<= 0 C) (<= C N) (= T (wrap (+ H C)))))
(assert (> N 0))
(push)(assert (not (inv 0 0 N)))(check-sat)(pop)
(assert (inv h t c))
; Pop and push preserve the cursor invariant and bounds for any N.
(push)(assert (> c 0))(assert (not (inv (wrap (+ h 1)) t (- c 1))))(check-sat)(pop)
(push)(assert (< c N))(assert (not (inv h (wrap (+ t 1)) (+ c 1))))(check-sat)(pop)
; A reusable slot's pop followed by push conserves the count.
(push)(assert (> c 0))(assert (not (inv (wrap (+ h 1)) (wrap (+ t 1)) c)))(check-sat)(pop)
; Equal cursors alone do not distinguish full from empty; count does.
(push)(assert (= h t))(assert (> c 0))(assert (< c N))(check-sat)(pop)
(push)(assert (= c N))(assert (not (= h t)))(check-sat)(pop)
(push)(assert (= c 0))(assert (not (= h t)))(check-sat)(pop)
; Mutants: pop without head, push without tail, pop without count.
(push)(assert (> c 0))(assert (not (inv h t (- c 1))))(check-sat)(pop)
(push)(assert (< c N))(assert (not (inv h t (+ c 1))))(check-sat)(pop)
(push)(assert (> c 0))(assert (not (inv (wrap (+ h 1)) t c)))(check-sat)(pop)
