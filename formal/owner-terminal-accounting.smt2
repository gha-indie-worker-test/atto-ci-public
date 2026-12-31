; Serialized message ledger: arbitrary nonnegative integer counts, no machine overflow proof.
; One active DATA callback; stop seals admission, abandons queued work, waits for physical return.
(set-logic QF_LIA)
(declare-const A Int)
(declare-const Q Int)
(declare-const R Int)
(declare-const S Int)
(declare-const F Int)
(declare-const B Int)
(declare-const sealed Bool)
(define-fun inv ((a Int)(q Int)(r Int)(s Int)(f Int)(b Int)) Bool
 (and (>= a 0) (>= q 0) (>= r 0) (<= r 1) (>= s 0) (>= f 0) (>= b 0)
      (= a (+ q r s f b))))
; Initialization.
(push)(assert (not (inv 0 0 0 0 0 0)))(check-sat)(pop)
(assert (inv A Q R S F B))
; Admit, dispatch, physically return successful/failed, abandon queued after seal.
(push)(assert (not sealed))(assert (not (inv (+ A 1) (+ Q 1) R S F B)))(check-sat)(pop)
(push)(assert (not sealed))(assert (> Q 0))(assert (= R 0))
(assert (not (inv A (- Q 1) 1 S F B)))(check-sat)(pop)
(push)(assert (= R 1))(assert (not (inv A Q 0 (+ S 1) F B)))(check-sat)(pop)
(push)(assert (= R 1))(assert (not (inv A Q 0 S (+ F 1) B)))(check-sat)(pop)
(push)(assert sealed)(assert (> Q 0))(assert (not (inv A (- Q 1) R S F (+ B 1))))(check-sat)(pop)
; Terminal receipt only after sealing and both queued and active counts reach zero.
(push)(assert sealed)(assert (= Q 0))(assert (= R 0))
(assert (not (and (= A (+ S F B)) (= A (+ (+ S F) B)))))(check-sat)(pop)
; An active callback cannot be terminally acknowledged under this guard.
(push)(assert (and sealed (= Q 0) (= R 0)))(assert (> R 0))(check-sat)(pop)
; Single message phase abstraction. IDs are single-use within an incarnation.
; 0 unseen, 1 queued, 2 active, 3 success, 4 failed, 5 abandoned.
(declare-const p Int)
(declare-const op Int)
(define-fun step ((phase Int)(action Int)(closed Bool)) Int
 (ite (and (= phase 0) (= action 0) (not closed)) 1
 (ite (and (= phase 1) (= action 1) (not closed)) 2
 (ite (and (= phase 2) (= action 2)) 3
 (ite (and (= phase 2) (= action 3)) 4
 (ite (and (= phase 1) (= action 4) closed) 5 phase))))))
(push)(assert (<= 0 p))(assert (<= p 5))
(assert (not (and (<= 0 (step p op sealed)) (<= (step p op sealed) 5))))(check-sat)(pop)
(push)(assert (<= 3 p))(assert (<= p 5))(assert (not (= (step p op sealed) p)))(check-sat)(pop)
(push)(assert (= p 2))(assert (= op 4))(assert sealed)(assert (not (= (step p op sealed) 2)))(check-sat)(pop)
; Controls: double-count success, release active without outcome, ignore active drain,
; and mutant allowing terminal phase to reopen. SAT witnesses required.
(push)(assert (= R 1))(assert (not (inv A Q 0 (+ S 2) F B)))(check-sat)(pop)
(push)(assert (= R 1))(assert (not (inv A Q 0 S F B)))(check-sat)(pop)
(push)(assert sealed)(assert (= Q 0))(assert (= R 1))(check-sat)(pop)
(push)(assert (<= 3 p))(assert (<= p 5))(assert (= op 0))(assert (not sealed))
(assert (not (= (ite (= op 0) 1 (step p op sealed)) p)))(check-sat)(pop)
