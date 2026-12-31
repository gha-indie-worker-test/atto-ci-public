; MODEL_ONLY: serialized epoch retirement, not an actual runtime refinement.
(set-logic QF_LIA)
(declare-const mode Int) ; open, closing, retired
(declare-const epoch Int)
(declare-const requested Int)
(declare-const op Int)
(declare-const p Int) ; pending reservations
(declare-const q Int) ; queued DATA
(declare-const h Int) ; active handlers
(declare-const io Int) ; physical I/O obligations
(declare-const cb Int) ; pending completion callbacks
(define-fun zero ((P Int) (Q Int) (H Int) (I Int) (C Int)) Bool
  (and (= P 0) (= Q 0) (= H 0) (= I 0) (= C 0)))
(define-fun valid ((M Int) (E Int) (P Int) (Q Int) (H Int) (I Int) (C Int)) Bool
  (and (<= 0 M 2) (> E 0) (>= P 0) (>= Q 0) (>= H 0) (>= I 0) (>= C 0)
    (=> (distinct M 0) (= P 0)) (=> (= M 2) (zero P Q H I C))))
(assert (and (valid mode epoch p q h io cb) (<= 0 op 11)))
(define-fun current () Bool (= requested epoch))
(define-fun active () Bool (distinct mode 2))
(define-fun reserve () Bool (and current (= op 0) (= mode 0)))
(define-fun commit () Bool (and current (= op 1) (= mode 0) (> p 0)))
(define-fun rollback () Bool (and current (= op 2) (> p 0)))
(define-fun dispatch () Bool (and current (= op 3) active (> q 0)))
(define-fun done () Bool (and current (= op 4) active (> h 0)))
(define-fun launch () Bool (and current (= op 5) active (> h 0)))
(define-fun complete () Bool (and current (= op 6) active (> io 0)))
(define-fun callback () Bool (and current (= op 7) active (> cb 0)))
(define-fun close () Bool (and current (= op 8) (= mode 0)))
(define-fun abort () Bool (and current (= op 9) active))
(define-fun retire () Bool (and current (= op 10) (= mode 1) (zero p q h io cb)))
(define-fun restart () Bool (and current (= op 11) (= mode 2)))
(define-fun m2 () Int (ite restart 0 (ite retire 2 (ite (or close abort) 1 mode))))
(define-fun e2 () Int (+ epoch (ite restart 1 0)))
(define-fun p2 () Int (ite (or close abort) 0 (+ p (ite reserve 1 0) (ite (or commit rollback) (- 1) 0))))
(define-fun q2 () Int (ite abort 0 (+ q (ite commit 1 0) (ite dispatch (- 1) 0))))
(define-fun h2 () Int (+ h (ite (or dispatch callback) 1 0) (ite done (- 1) 0)))
(define-fun i2 () Int (+ io (ite launch 1 0) (ite complete (- 1) 0)))
(define-fun c2 () Int (+ cb (ite complete 1 0) (ite callback (- 1) 0)))
(define-fun changed () Bool (or (distinct mode m2) (distinct epoch e2) (distinct p p2)
  (distinct q q2) (distinct h h2) (distinct io i2) (distinct cb c2)))
; Inductive invariant and transition safety.
(push)(assert (not (valid 0 1 0 0 0 0 0)))(check-sat)(pop)
(push)(assert (not (valid m2 e2 p2 q2 h2 i2 c2)))(check-sat)(pop)
(push)(assert (not current))(assert changed)(check-sat)(pop)
(push)(assert (distinct mode 0))(assert (or reserve commit))(check-sat)(pop)
(push)(assert retire)(assert (not (zero p q h io cb)))(check-sat)(pop)
(push)(assert restart)(assert (or (not (zero p2 q2 h2 i2 c2)) (distinct e2 (+ epoch 1))))(check-sat)(pop)
(push)(assert (= mode 2))(assert (not restart))(assert changed)(check-sat)(pop)
; Closing with all obligations settled cannot create work within the epoch.
(push)(assert (= mode 1))(assert (zero p q h io cb))(assert (not (zero p2 q2 h2 i2 c2)))(check-sat)(pop)
; Forced discard cannot silently retire handlers or physical I/O/callback obligations.
(push)(assert abort)(assert (or (distinct h2 h) (distinct i2 io) (distinct c2 cb)))(check-sat)(pop)
; An I/O completion transfers obligation to a callback; callback dispatch transfers to a handler.
(push)(assert complete)(assert (distinct (+ i2 c2) (+ io cb)))(check-sat)(pop)
(push)(assert callback)(assert (distinct (+ h2 c2) (+ h cb)))(check-sat)(pop)
(push)(assert (not restart))(assert (distinct epoch e2))(check-sat)(pop)
; Nonvacuity: every operation is reachable in the abstract precondition domain.
(push)(assert reserve)(check-sat)(pop)
(push)(assert commit)(check-sat)(pop)
(push)(assert rollback)(check-sat)(pop)
(push)(assert dispatch)(check-sat)(pop)
(push)(assert done)(check-sat)(pop)
(push)(assert launch)(assert (= mode 1))(check-sat)(pop)
(push)(assert complete)(check-sat)(pop)
(push)(assert callback)(check-sat)(pop)
(push)(assert close)(check-sat)(pop)
(push)(assert abort)(check-sat)(pop)
(push)(assert retire)(check-sat)(pop)
(push)(assert restart)(check-sat)(pop)
; Weakened retirement guards admit unsafe states. Queue-drained is not quiescence.
(push)(assert (= mode 1))(assert (= p 0))(assert (= q 0))(assert (> h 0))(assert (= io 0))(assert (= cb 0))(check-sat)(pop)
(push)(assert (= mode 1))(assert (= p 0))(assert (= q 0))(assert (= h 0))(assert (> io 0))(assert (= cb 0))(check-sat)(pop)
(push)(assert (= mode 1))(assert (= p 0))(assert (= q 0))(assert (= h 0))(assert (= io 0))(assert (> cb 0))(check-sat)(pop)
(push)(assert (= mode 1))(assert (= p 0))(assert (> q 0))(assert (= h 0))(assert (= io 0))(assert (= cb 0))(check-sat)(pop)
