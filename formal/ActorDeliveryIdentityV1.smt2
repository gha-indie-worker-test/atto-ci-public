; MODEL_ONLY: one arbitrary identity (generation, serial), abstract other liabilities.
; This proves local inductive obligations, not global identity allocation, FIFO,
; physical ownership, concurrency, fairness or compiler/runtime refinement.
(set-logic QF_LIA)
(declare-const epoch Int)
(declare-const identityEpoch Int)
(declare-const presented Int)
(declare-const target Bool)
(declare-const others Int)
(declare-const mode Int) ; 0 open, 1 drain, 2 abort
(declare-const stage Int) ; 0 unused, 1 reserved, 2 queued, 3 running, 4 processed,
; 5 durable, 6 acked, 7 rolled back, 8 discarded, 9 failed, 10 retired processed, 11 retired durable
(declare-const op Int) ; reserve, commit, rollback, dispatch, process, persist, ack,
; fail, retire processed, retire durable, close, abort, restart
(define-fun live ((s Int)) Bool (<= 1 s 5))
(define-fun accepted ((s Int)) Bool (or (<= 2 s 6) (<= 8 s 11)))
(define-fun valid ((e Int) (m Int) (s Int)) Bool
  (and (> e 0) (> identityEpoch 0) (<= 0 m 2) (<= 0 s 11)
    (=> (live s) (= identityEpoch e))
    (=> (> identityEpoch e) (= s 0))
    (=> (and (= identityEpoch e) (distinct m 0)) (distinct s 1))
    (=> (and (= identityEpoch e) (= m 2)) (distinct s 2))))
(assert (and (valid epoch mode stage) (>= others 0) (<= 0 op 12)))
(define-fun current () Bool (= presented epoch))
(define-fun own () Bool (and current target (= identityEpoch epoch)))
(define-fun reserve () Bool (and own (= op 0) (= stage 0) (= mode 0)))
(define-fun commit () Bool (and own (= op 1) (= stage 1) (= mode 0)))
(define-fun rollback () Bool (and own (= op 2) (= stage 1)))
(define-fun dispatch () Bool (and own (= op 3) (= stage 2) (distinct mode 2)))
(define-fun process () Bool (and own (= op 4) (= stage 3)))
(define-fun persist () Bool (and own (= op 5) (= stage 4) (distinct mode 2)))
(define-fun ack () Bool (and own (= op 6) (= stage 5) (distinct mode 2)))
(define-fun fail () Bool (and own (= op 7) (= stage 3)))
(define-fun retireP () Bool (and own (= op 8) (= stage 4) (= mode 2)))
(define-fun retireD () Bool (and own (= op 9) (= stage 5) (= mode 2)))
(define-fun close () Bool (and current (= op 10) (= mode 0)))
(define-fun abort () Bool (and current (= op 11) (distinct mode 2)))
(define-fun restart () Bool (and current (= op 12) (distinct mode 0) (= others 0) (not (live stage))))
(define-fun nextStage () Int
 (ite reserve 1 (ite commit 2 (ite rollback 7 (ite dispatch 3 (ite process 4
 (ite persist 5 (ite ack 6 (ite fail 9 (ite retireP 10 (ite retireD 11
 (ite (and (or close abort) (= identityEpoch epoch) (= stage 1)) 7
 (ite (and abort (= identityEpoch epoch) (= stage 2)) 8 stage)))))))))))))
(define-fun nextMode () Int (ite restart 0 (ite abort 2 (ite close 1 mode))))
(define-fun nextEpoch () Int (+ epoch (ite restart 1 0)))
(define-fun rank ((s Int)) Int (ite (= s 2) 4 (ite (= s 3) 3 (ite (= s 4) 2 (ite (= s 5) 1 0)))))
; Base case (stage unused, open, positive epoch/identityEpoch).
(push)(assert (not (valid epoch 0 0)))(check-sat)(pop)
; Inductive invariant.
(push)(assert (not (valid nextEpoch nextMode nextStage)))(check-sat)(pop)
; Old identities and stale events are inert.
(push)(assert (< identityEpoch epoch))(assert (distinct stage nextStage))(check-sat)(pop)
(push)(assert (not current))(assert (or (distinct stage nextStage) (distinct mode nextMode) (distinct epoch nextEpoch)))(check-sat)(pop)
; Targeted events must never mutate another identity.
(push)(assert (not target))(assert (<= op 9))(assert (distinct stage nextStage))(check-sat)(pop)
; A terminal identity is immutable; an accepted identity cannot be lost.
(push)(assert (>= stage 6))(assert (distinct stage nextStage))(check-sat)(pop)
(push)(assert (accepted stage))(assert (not (accepted nextStage)))(check-sat)(pop)
; Acknowledgement requires durable stage and cannot occur twice.
(push)(assert (distinct stage 6))(assert (= nextStage 6))(assert (not (and (= stage 5) ack)))(check-sat)(pop)
; Closed mode prevents reserve and commit.
(push)(assert (distinct mode 0))(assert (or reserve commit))(check-sat)(pop)
; Restart cannot discard a liability, including arbitrary other obligations.
(push)(assert (or (live stage) (> others 0)))(assert restart)(check-sat)(pop)
; Nonincrease after close and strict decrease for modeled productive identity events.
(push)(assert (distinct mode 0))(assert (not restart))(assert (> (rank nextStage) (rank stage)))(check-sat)(pop)
(push)(assert (or dispatch process persist ack fail retireP retireD (and abort (= stage 2) (= identityEpoch epoch))))(assert (>= (rank nextStage) (rank stage)))(check-sat)(pop)
; Nonvacuity witnesses (each operation plus stale and non-target event).
(push)(assert reserve)(check-sat)(pop)
(push)(assert commit)(check-sat)(pop)
(push)(assert rollback)(check-sat)(pop)
(push)(assert dispatch)(check-sat)(pop)
(push)(assert process)(check-sat)(pop)
(push)(assert persist)(check-sat)(pop)
(push)(assert ack)(check-sat)(pop)
(push)(assert fail)(check-sat)(pop)
(push)(assert retireP)(check-sat)(pop)
(push)(assert retireD)(check-sat)(pop)
(push)(assert close)(check-sat)(pop)
(push)(assert abort)(check-sat)(pop)
(push)(assert restart)(check-sat)(pop)
(push)(assert (not current))(check-sat)(pop)
(push)(assert (not target))(check-sat)(pop)
; Mutation witnesses: allow premature ack, resurrect a terminal identity, restart with liabilities.
(push)(assert own)(assert (= op 6))(assert (= stage 4))(assert (distinct mode 2))(check-sat)(pop)
(push)(assert own)(assert (= op 0))(assert (= stage 6))(assert (= mode 0))(check-sat)(pop)
(push)(assert current)(assert (= op 12))(assert (distinct mode 0))(assert (> others 0))(check-sat)(pop)
