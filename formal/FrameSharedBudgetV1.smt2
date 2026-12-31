; Shared logical retained-payload charges. Fail-atomic nonreentrant callbacks.
; Serialized mathematical accounting, not physical JVM memory residency.
(set-logic QF_LIA)
(declare-const actorLimit Int)
(declare-const runtimeLimit Int)
(declare-const frameLimit Int)
(declare-const frame Int)
(declare-const otherActor Int)
(declare-const otherRuntime Int)
(declare-const size Int)
(declare-const op Int)
(declare-const callbackOK Bool)
; op: 0 reserve, 1 refund, 2 unrelated actor charge, 3 unrelated actor refund
(assert (and (<= 0 frame frameLimit) (>= otherActor 0) (>= otherRuntime 0)
 (<= (+ frame otherActor) actorLimit) (<= (+ frame otherActor otherRuntime) runtimeLimit) (> size 0)))
(define-fun allowed () Bool
 (or (and (= op 0) (<= size (- frameLimit frame)) (<= size (- actorLimit frame otherActor)) (<= size (- runtimeLimit frame otherActor otherRuntime)))
     (and (= op 1) (<= size frame))
     (and (= op 2) (<= size (- actorLimit frame otherActor)) (<= size (- runtimeLimit frame otherActor otherRuntime)))
     (and (= op 3) (<= size otherActor))))
(define-fun commit () Bool (and allowed callbackOK))
(define-fun fn () Int (+ frame (ite (and commit (= op 0)) size (ite (and commit (= op 1)) (- size) 0))))
(define-fun on () Int (+ otherActor (ite (and commit (= op 2)) size (ite (and commit (= op 3)) (- size) 0))))
(define-fun an () Int (+ fn on))
(define-fun rn () Int (+ an otherRuntime))
; 1 preserve frame, actor and runtime bounds
(push) (assert (not (and (<= 0 fn frameLimit) (>= on 0) (<= an actorLimit) (<= rn runtimeLimit)))) (check-sat) (pop)
; 2 actor or runtime limit denial leaves frame charge unchanged
(push) (assert (= op 0)) (assert (or (> size (- actorLimit frame otherActor)) (> size (- runtimeLimit frame otherActor otherRuntime)))) (assert (not (= fn frame))) (check-sat) (pop)
; 3 callback failure changes neither ledger
(push) (assert (not callbackOK)) (assert (or (not (= fn frame)) (not (= on otherActor)))) (check-sat) (pop)
; 4 successful frame reservation increments both aggregate charges exactly
(push) (assert commit) (assert (= op 0)) (assert (or (not (= an (+ frame otherActor size))) (not (= rn (+ frame otherActor otherRuntime size))))) (check-sat) (pop)
; 5 successful refund decrements both aggregate charges exactly
(push) (assert commit) (assert (= op 1)) (assert (or (not (= an (- (+ frame otherActor) size))) (not (= rn (- (+ frame otherActor otherRuntime) size))))) (check-sat) (pop)
; 6 frame refund cannot refund unrelated payload
(push) (assert (= op 1)) (assert (not (= on otherActor))) (check-sat) (pop)
; 7 unrelated accounting cannot consume frame charge
(push) (assert (or (= op 2) (= op 3))) (assert (not (= fn frame))) (check-sat) (pop)
; 8 full valid frame refund leaves exact unrelated charge
(push) (assert commit) (assert (= op 1)) (assert (= size frame)) (assert (or (not (= fn 0)) (not (= an otherActor)))) (check-sat) (pop)
; 9 control: ignoring actor budget despite individual frame and runtime capacity
(push) (assert (<= size (- frameLimit frame))) (assert (<= size (- runtimeLimit frame otherActor otherRuntime))) (assert (> size (- actorLimit frame otherActor))) (check-sat) (pop)
; 10 control: ignoring runtime limit despite actor and frame capacity
(push) (assert (<= size (- frameLimit frame))) (assert (<= size (- actorLimit frame otherActor))) (assert (> size (- runtimeLimit frame otherActor otherRuntime))) (check-sat) (pop)
; 11 control: refund ledger despite failed callback creates discrepancy
(push) (assert (= op 1)) (assert allowed) (assert (not callbackOK)) (assert (not (= (- frame size) fn))) (check-sat) (pop)
