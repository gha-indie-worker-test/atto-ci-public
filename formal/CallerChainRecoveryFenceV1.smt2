; Two-phase recovery admission fence. Search observes truthful catch decisions;
; cleanup acknowledgements and failure classification are trusted inputs.
; This is not a concrete exception engine or a scheduling/fairness proof.
(set-logic QF_LIA)
; Effect: 1 ordinary throw, 2 raise, 3 panic, 4 cancellation/host fatal.
; Phase: 0 catch search, 1 cleanup fence, 2 recovery, 3 caught/outward, 4 terminal.
(declare-const n Int)
(declare-const cursor Int)
(declare-const pending Int)
(declare-const effect Int)
(declare-const phase Int)
(declare-const caught Bool)
(declare-const fatal Bool)
(declare-const matches Bool)
(declare-const ack Bool)
(declare-const cleanup-fatal Bool)
(define-fun inv ((c Int) (p Int) (e Int) (q Int) (h Bool) (f Bool)) Bool
 (and (<= 1 n) (<= n 8) (<= 0 c) (<= c n)
      (<= 0 p) (<= p n) (<= 1 e) (<= e 4) (<= 0 q) (<= q 4)
      (=> (= q 0) (and (= e 1) (< c n) (not h) (not f)))
      (=> h (and (= e 1) (> c 0)))
      (=> (= q 1) (or h (= c n) (distinct e 1)))
      (=> (= q 2) (and (= p 0) (not h) (not f)
            (or (= e 2) (and (= e 1) (= c n)))))
      (=> (= q 3) (and (= p 0) (not f) (or (= e 1) (= e 2))))
      (=> (= q 4) (and (= p 0) (or f (>= e 3))))))
(assert (inv cursor pending effect phase caught fatal))
; Each transition processes exactly one event.
; 0 visit catch decision; 1 cleanup acknowledgement; 2 enter appropriate routing;
; 3 delegate/resolve represented as exit only, identity unchanged in this model.
(declare-const op Int)
(assert (and (<= 0 op) (<= op 3)))
(define-fun visit () Bool (and (= phase 0) (= op 0)))
(define-fun drain () Bool (and (= phase 1) (= op 1) (> pending 0) ack))
(define-fun route () Bool (and (= phase 1) (= op 2) (= pending 0)))
(define-fun recover-exit () Bool (and (= phase 2) (= op 3)))
(define-fun cursor2 () Int (ite visit (+ cursor 1) cursor))
(define-fun pending2 () Int (ite drain (- pending 1) pending))
(define-fun caught2 () Bool (or caught (and visit matches)))
(define-fun fatal2 () Bool (or fatal (and drain cleanup-fatal)))
(define-fun phase2 () Int
 (ite visit (ite (or matches (= cursor2 n)) 1 0)
 (ite route (ite (or fatal (>= effect 3)) 4 (ite caught 3 2))
 (ite recover-exit 3 phase))))
(define-fun allowed () Bool (or visit drain route recover-exit))
(define-fun changed () Bool
 (or (distinct cursor cursor2) (distinct pending pending2)
     (distinct caught caught2) (distinct fatal fatal2) (distinct phase phase2)))
; Inductive rank for strictly advancing fence operations. Does not prove ack liveness.
(define-fun rank ((c Int) (p Int) (q Int)) Int
 (ite (= q 0) (+ (- n c) p 2) (ite (= q 1) (+ p 2) (ite (= q 2) 1 0))))
; 10 counterexample queries.
(push)(assert (not (inv cursor2 pending2 effect phase2 caught2 fatal2)))(check-sat)(pop)
(push)(assert (not allowed))(assert changed)(check-sat)(pop)
(push)(assert (= phase2 2))(assert (> pending2 0))(check-sat)(pop)
(push)(assert (= phase2 2))(assert (= effect 1))(assert (< cursor2 n))(check-sat)(pop)
(push)(assert (= phase2 2))(assert caught2)(check-sat)(pop)
(push)(assert (= phase2 2))(assert (or fatal2 (>= effect 3)))(check-sat)(pop)
(push)(assert (and (= phase 1) (= op 1) (not ack)))(assert changed)(check-sat)(pop)
(push)(assert allowed)(assert (>= (rank cursor2 pending2 phase2) (rank cursor pending phase)))(check-sat)(pop)
(push)(assert (>= phase 3))(assert changed)(check-sat)(pop)
(push)(assert (= effect 2))(assert visit)(check-sat)(pop)
; Six SAT controls: outer catch wins; last search miss; raise route; fatal override;
; failed ack stutters; weakening the catch-exhaustion fence admits a premature route.
(push)(assert (= n 3))(assert (= cursor 2))(assert visit)(assert matches)(assert caught2)(assert (= phase2 1))(check-sat)(pop)
(push)(assert (= n 3))(assert (= cursor 2))(assert visit)(assert (not matches))(assert (= cursor2 n))(assert (= phase2 1))(check-sat)(pop)
(push)(assert (= effect 2))(assert route)(assert (= phase2 2))(check-sat)(pop)
(push)(assert (= effect 2))(assert drain)(assert cleanup-fatal)(assert fatal2)(check-sat)(pop)
(push)(assert (= phase 1))(assert (> pending 0))(assert (= op 1))(assert (not ack))(assert (not changed))(check-sat)(pop)
(push)(assert (= phase 0))(assert (= pending 0))(assert (< cursor n))(assert (not caught))(assert (not fatal))(check-sat)(pop)
