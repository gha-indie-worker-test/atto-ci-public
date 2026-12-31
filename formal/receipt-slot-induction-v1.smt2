; MODEL_ONLY: one serialized domain, arbitrary positive integer capacity.
; The issuer and generation are supplied by trusted authentication; no actual
; resource deallocation, scheduler, notice delivery or identity allocation proof.
(set-logic AUFLIA)
(declare-const n Int)
(declare-const maxEpoch Int)
(declare-const domain Int)
(declare-const epoch Int)
(declare-const phase Int)
(declare-const slots (Array Int Int))
(declare-const op Int)
(declare-const i Int)
(declare-const j Int)
(declare-const issuer Int)
(declare-const receiptEpoch Int)
; 0 held, 1 physically returned with issued receipt, 2 consumed.
; phase: 0 active, 1 stopped, 2 notice published, 3 retired.
(define-fun inside ((k Int)) Bool (and (<= 0 k) (< k n)))
(define-fun done ((a (Array Int Int))) Bool
  (forall ((k Int)) (=> (inside k) (= (select a k) 2))))
(define-fun invariant ((e Int)(p Int)(a (Array Int Int))) Bool
  (and (> n 0) (> maxEpoch 0) (> domain 0) (<= 1 e) (<= e maxEpoch)
       (<= 0 p) (<= p 3)
       (forall ((k Int)) (=> (inside k) (and (<= 0 (select a k)) (<= (select a k) 2))))
       (=> (>= p 2) (done a))))
(define-fun old () Int (select slots i))
(define-fun authentic () Bool (and (= issuer domain) (= receiptEpoch epoch)))
(define-fun returnOK () Bool (and (= op 0) (<= phase 1) (inside i) authentic (= old 0)))
(define-fun ackOK () Bool (and (= op 1) (<= phase 1) (inside i) authentic (= old 1)))
(define-fun stopOK () Bool (and (= op 2) (= phase 0)))
(define-fun noticeOK () Bool (and (= op 3) (= phase 1) (done slots)))
(define-fun retireOK () Bool (and (= op 4) (= phase 2)))
(define-fun restartOK () Bool (and (= op 5) (= phase 3) (< epoch maxEpoch)))
(define-fun en () Int (ite restartOK (+ epoch 1) epoch))
(define-fun pn () Int (ite restartOK 0 (ite stopOK 1 (ite noticeOK 2 (ite retireOK 3 phase)))))
(define-fun an () (Array Int Int)
  (ite restartOK ((as const (Array Int Int)) 0)
    (ite returnOK (store slots i 1) (ite ackOK (store slots i 2) slots))))
; 1 initial validity
(push)(assert (> n 0))(assert (> maxEpoch 0))(assert (> domain 0))
(assert (not (invariant 1 0 ((as const (Array Int Int)) 0))))(check-sat)(pop)
(assert (invariant epoch phase slots))
; 2 inductive preservation
(push)(assert (not (invariant en pn an)))(check-sat)(pop)
; 3 foreign or stale receipts cannot change state
(push)(assert (or (= op 0) (= op 1)))(assert (not authentic))
(assert (or (distinct en epoch) (distinct pn phase) (distinct an slots)))(check-sat)(pop)
; 4 invalid slot cannot change state
(push)(assert (or (= op 0) (= op 1)))(assert (not (inside i)))
(assert (or (distinct en epoch) (distinct pn phase) (distinct an slots)))(check-sat)(pop)
; 5 acknowledgment before return denied; 6 replay denied
(push)(assert (= op 1))(assert (inside i))(assert (= old 0))(assert (distinct an slots))(check-sat)(pop)
(push)(assert (= op 1))(assert (inside i))(assert (= old 2))(assert (distinct an slots))(check-sat)(pop)
; 7 unrelated slot unchanged (except authenticated generation rotation)
(push)(assert (not restartOK))(assert (inside j))(assert (distinct j i))
(assert (distinct (select an j) (select slots j)))(check-sat)(pop)
; 8 exact one-step return/ack status increment
(push)(assert (or returnOK ackOK))(assert (distinct (select an i) (+ old 1)))(check-sat)(pop)
; 9 no notice/retirement with outstanding debt
(push)(assert (>= pn 2))(assert (inside j))(assert (distinct (select an j) 2))(check-sat)(pop)
; 10 generation advances only after retirement; 11 exhausted generation cannot rotate
(push)(assert (distinct en epoch))(assert (or (distinct phase 3) (not (done slots)) (distinct en (+ epoch 1))))(check-sat)(pop)
(push)(assert (= epoch maxEpoch))(assert (distinct en epoch))(check-sat)(pop)
; 12 every new generation begins fully charged and active
(push)(assert restartOK)(assert (or (distinct pn 0) (and (inside j) (distinct (select an j) 0))))(check-sat)(pop)
; Nonvacuity: valid return, acknowledgment after STOP, terminal notice, restart.
(push)(assert returnOK)(check-sat)(pop)
(push)(assert ackOK)(assert (= phase 1))(check-sat)(pop)
(push)(assert noticeOK)(check-sat)(pop)
(push)(assert restartOK)(check-sat)(pop)
; Mutations: omit issuer, epoch, returned status, terminal debt guards.
(push)(assert (= op 1))(assert (<= phase 1))(assert (inside i))(assert (= old 1))
(assert (= receiptEpoch epoch))(assert (distinct issuer domain))
(assert (distinct (store slots i 2) an))(check-sat)(pop)
(push)(assert (= op 1))(assert (<= phase 1))(assert (inside i))(assert (= old 1))
(assert (= issuer domain))(assert (distinct receiptEpoch epoch))
(assert (distinct (store slots i 2) an))(check-sat)(pop)
(push)(assert (= op 1))(assert (<= phase 1))(assert (inside i))(assert authentic)(assert (= old 0))
(assert (distinct (store slots i 2) an))(check-sat)(pop)
(push)(assert (= op 3))(assert (= phase 1))(assert (inside j))(assert (distinct (select slots j) 2))
(assert (not (invariant epoch 2 slots)))(check-sat)(pop)
