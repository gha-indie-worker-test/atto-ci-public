; Abstract serialized reader/writer accounting, arbitrary positive capacity.
; Release is assumed authenticated by an independent live-ticket registry.
; Retirement stops admission but does not extinguish existing authority.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const r Int)
(declare-const w Int)
(declare-const closed Bool)
(declare-const dead Bool)
(declare-const rr Int)
(declare-const ww Int)
(declare-const cc Bool)
(declare-const dd Bool)
(declare-const op Int)
(define-fun inv ((n Int) (a Int) (b Int) (c Bool) (d Bool)) Bool
  (and (> n 0) (<= 0 a n) (<= 0 b 1) (<= (+ a b) n)
       (=> (= b 1) (= a 0)) (=> d (and c (= a 0) (= b 0)))))
(define-fun pre () Bool (inv cap r w closed dead))
(define-fun post () Bool (inv cap rr ww cc dd))
(define-fun next () Bool
  (or
    (and (= op 0) (not closed) (not dead) (= w 0) (< r cap)
         (= rr (+ r 1)) (= ww w) (= cc closed) (= dd dead))
    (and (= op 1) (not closed) (not dead) (= r 0) (= w 0)
         (= rr r) (= ww 1) (= cc closed) (= dd dead))
    (and (= op 2) (> r 0) (not dead) (= rr (- r 1)) (= ww w) (= cc closed) (= dd dead))
    (and (= op 3) (= w 1) (not dead) (= rr r) (= ww 0) (= cc closed) (= dd dead))
    (and (= op 4) (not closed) (= rr r) (= ww w) cc (= dd dead))
    (and (= op 5) closed (not dead) (= r 0) (= w 0) (= rr r) (= ww w) cc dd)))
; Initialization, induction, reader/writer exclusion, capacity, closure,
; retirement debt conservation, final reclamation, release conservation.
(push) (assert (> cap 0)) (assert (= r 0)) (assert (= w 0)) (assert (not closed)) (assert (not dead)) (assert (not pre)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (not post)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (> rr 0)) (assert (= ww 1)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (> (+ rr ww) cap)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert closed) (assert (> (+ rr ww) (+ r w))) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (= op 4)) (assert (not (= (+ rr ww) (+ r w)))) (check-sat) (pop)
(push) (assert pre) (assert next) (assert dd) (assert (> (+ rr ww) 0)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (or (= op 2) (= op 3))) (assert (not (= (+ rr ww) (- (+ r w) 1)))) (check-sat) (pop)
; All operations reachable in some invariant state (non-vacuity).
(push) (assert pre) (assert next) (assert (= op 0)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (= op 1)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (= op 2)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (= op 3)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (= op 4)) (check-sat) (pop)
(push) (assert pre) (assert next) (assert (= op 5)) (check-sat) (pop)
; Weakened rules: reader at capacity, writer with live readers,
; premature reclaim, release without a reader. Each violates invariant.
(push) (assert pre) (assert (not closed)) (assert (= r cap)) (assert (= w 0)) (assert (= rr (+ r 1))) (assert (= ww w)) (assert (= cc closed)) (assert (= dd dead)) (assert (not post)) (check-sat) (pop)
(push) (assert pre) (assert (not closed)) (assert (> r 0)) (assert (= rr r)) (assert (= ww 1)) (assert (= cc closed)) (assert (= dd dead)) (assert (not post)) (check-sat) (pop)
(push) (assert pre) (assert closed) (assert (> (+ r w) 0)) (assert (= rr r)) (assert (= ww w)) (assert cc) (assert dd) (assert (not post)) (check-sat) (pop)
(push) (assert pre) (assert (not dead)) (assert (= r 0)) (assert (= rr (- r 1))) (assert (= ww w)) (assert (= cc closed)) (assert (= dd dead)) (assert (not post)) (check-sat) (pop)
