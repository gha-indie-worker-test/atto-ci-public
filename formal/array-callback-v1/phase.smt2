; callback lifecycle: phase 0 idle, 1 running, 2 callback, 3 poisoned
; actions 0 enter, 1 print, 2 callback return, 3 callback throw, 4 finish, 5 checked failure.
(set-logic QF_LIA)
(declare-const p Int)
(declare-const op Int)
(assert (<= 0 p 3))
(define-fun next () Int (ite (and (= p 0) (= op 0)) 1
  (ite (and (= p 1) (= op 1)) 2
    (ite (and (= p 2) (= op 2)) 1
      (ite (and (= p 2) (= op 3)) 3
        (ite (and (= p 1) (or (= op 4) (= op 5))) 0 p))))))
(push)(assert (not (<= 0 next 3)))(check-sat)(pop)
(push)(assert (= p 3))(assert (distinct next 3))(check-sat)(pop)
(push)(assert (and (= p 2) (= op 0)))(assert (distinct next 2))(check-sat)(pop)
(push)(assert (and (= p 2) (= op 3)))(assert (distinct next 3))(check-sat)(pop)
(push)(assert (and (= p 2) (or (= op 4) (= op 5))))(assert (distinct next 2))(check-sat)(pop)
(push)(assert (and (= p 1) (or (= op 4) (= op 5))))(assert (distinct next 0))(check-sat)(pop)
(push)(assert (= p 0))(assert (= op 0))(assert (= next 1))(check-sat)(pop)
(push)(assert (= p 2))(assert (= op 2))(assert (= next 1))(check-sat)(pop)
(push)(assert (= p 2))(assert (= op 3))(assert (= next 3))(check-sat)(pop)
