; Parametric per-parent child debt, with in-flight reservations counted separately.
; Serialized accounting abstraction, not a proof of runtime concurrency or physical free.
(set-logic QF_LIA)
(declare-const depth Int)
(declare-const maxdepth Int)
(declare-const limit Int)
(declare-const reserved Int)
(declare-const children Int)
(declare-const debt Int)
(declare-const pins Int)
(declare-const active Bool)
(declare-const retired Bool)
(declare-const sealed Bool)
(declare-const op Int)
; 0 reserve, 1 commit, 2 rollback, 3 child-exit, 4 parent-exit,
; 5 retire, 6 cancel, 7 pin, 8 unpin
(define-fun inv ((r Int)(c Int)(d Int)(p Int)(a Bool)) Bool
 (and (<= 0 r) (<= 0 c) (<= 0 d limit) (= d (+ r c))
      (<= 0 p limit) (=> (not a) (= d 0))))
(assert (and (> limit 0) (<= 1 depth maxdepth) (inv reserved children debt pins active)))
(define-fun enabled () Bool
 (or (and (= op 0) active (not retired) (not sealed) (< depth maxdepth) (< debt limit))
     (and (= op 1) active (> reserved 0))
     (and (= op 2) active (> reserved 0))
     (and (= op 3) active (> children 0))
     (and (= op 4) active (= debt 0))
     (= op 5) (and (= op 6) active)
     (and (= op 7) active (not retired) (not sealed) (< pins limit))
     (and (= op 8) (> pins 0))))
(define-fun rn () Int (+ reserved (ite (= op 0) 1 (ite (or (= op 1) (= op 2)) (- 1) 0))))
(define-fun cn () Int (+ children (ite (= op 1) 1 (ite (= op 3) (- 1) 0))))
(define-fun dn () Int (+ debt (ite (= op 0) 1 (ite (or (= op 2) (= op 3)) (- 1) 0))))
(define-fun pn () Int (+ pins (ite (= op 7) 1 (ite (= op 8) (- 1) 0))))
(define-fun an () Bool (and active (not (= op 4))))
(define-fun ret () Bool (or retired (= op 5)))
(define-fun seal () Bool (or sealed (= op 6)))
(define-fun reclaim () Bool (and ret (not an) (= dn 0) (= pn 0)))
; 1 exact debt and bounded pin counts inductive
(push) (assert enabled) (assert (not (inv rn cn dn pn an))) (check-sat) (pop)
; 2 cancellation or retirement seals new child and pin admission
(push) (assert enabled) (assert (or sealed retired)) (assert (or (= op 0) (= op 7))) (check-sat) (pop)
; 3 depth exhaustion excludes new child reservation
(push) (assert enabled) (assert (= depth maxdepth)) (assert (= op 0)) (check-sat) (pop)
; 4 a reservation commits without changing total debt
(push) (assert enabled) (assert (= op 1)) (assert (not (= dn debt))) (check-sat) (pop)
; 5 rollback returns exactly one pending obligation
(push) (assert enabled) (assert (= op 2)) (assert (or (not (= rn (- reserved 1))) (not (= dn (- debt 1))) (not (= cn children)))) (check-sat) (pop)
; 6 parent exit requires no child or reservation
(push) (assert enabled) (assert (= op 4)) (assert (> (+ reserved children) 0)) (check-sat) (pop)
; 7 reclaim never has a pin, turn or child debt
(push) (assert enabled) (assert reclaim) (assert (or an (> pn 0) (> rn 0) (> cn 0))) (check-sat) (pop)
; 8 cancel does not erase outstanding physical obligations
(push) (assert enabled) (assert (= op 6)) (assert (or (not (= dn debt)) (not (= pn pins)) (not an) (not seal))) (check-sat) (pop)
; 9 terminal reclamation is preserved by every enabled later transition
(push) (assert enabled) (assert retired) (assert (not active)) (assert (= debt 0)) (assert (= pins 0)) (assert (not reclaim)) (check-sat) (pop)
; 10 eligible cleanup reduces rank by one (commit is neutral)
(push) (assert enabled) (assert (or (= op 2) (= op 3) (= op 4) (= op 8)))
(assert (not (= (+ dn pn (ite an 1 0)) (- (+ debt pins (ite active 1 0)) 1)))) (check-sat) (pop)
; 11 mutant: forget rollback refund
(push) (assert enabled) (assert (= op 2)) (assert (not (inv rn cn debt pn an))) (check-sat) (pop)
; 12 mutant: parent exits despite live child
(push) (assert active) (assert (> children 0)) (assert (not (inv reserved children debt pins false))) (check-sat) (pop)
; 13 mutant: ignore pins when reclaiming
(push) (assert retired) (assert (not active)) (assert (> pins 0)) (assert (= debt 0)) (check-sat) (pop)
; 14 positive control: already reserved child can commit after cancellation
(push) (assert enabled) (assert (= op 1)) (assert sealed) (check-sat) (pop)
