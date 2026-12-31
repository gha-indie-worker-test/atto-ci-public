; MODEL_ONLY: serialized mailbox aggregate counts and weighted byte credits.
; The selection of an actual ticket/message and its extent is trusted.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const b Int)
(declare-const maxSerial Int)
(declare-const p Int)
(declare-const q Int)
(declare-const pb Int)
(declare-const qb Int)
(declare-const serial Int)
(declare-const closed Bool)
(declare-const op Int)
(declare-const w Int)
(define-fun extent ((count Int)(bytes Int)) Bool
 (and (>= count 0) (>= bytes (* 7 count)) (<= bytes (* 265 count))))
(define-fun inv ((a Int)(d Int)(e Int)(f Int)(s Int)(c Bool)) Bool
 (and (> n 0) (>= b 7) (> maxSerial 0)
  (extent a e) (extent d f) (<= (+ a d) n) (<= (+ e f) b)
  (<= (+ a d) s) (<= s maxSerial) (=> c (= a 0))))
(define-fun validWeight () Bool (and (<= 7 w) (<= w 265)))
(define-fun fromPending () Bool (and (> p 0) validWeight (extent (- p 1) (- pb w))))
(define-fun fromQueue () Bool (and (> q 0) validWeight (extent (- q 1) (- qb w))))
; reserve, commit, rollback, poll, close, abort, no-op.
(define-fun legal () Bool (or
 (and (= op 0) (not closed) (< serial maxSerial) (< (+ p q) n) validWeight (<= (+ pb qb w) b))
 (and (= op 1) (not closed) fromPending)
 (and (= op 2) fromPending)
 (and (= op 3) fromQueue)
 (= op 4) (= op 5) (= op 6)))
(define-fun pn () Int (ite (or (= op 4) (= op 5)) 0 (+ p (ite (= op 0) 1 (ite (or (= op 1) (= op 2)) (- 1) 0)))))
(define-fun qn () Int (ite (= op 5) 0 (+ q (ite (= op 1) 1 (ite (= op 3) (- 1) 0)))))
(define-fun pbn () Int (ite (or (= op 4) (= op 5)) 0 (+ pb (ite (= op 0) w (ite (or (= op 1) (= op 2)) (- w) 0)))))
(define-fun qbn () Int (ite (= op 5) 0 (+ qb (ite (= op 1) w (ite (= op 3) (- w) 0)))))
(define-fun sn () Int (+ serial (ite (= op 0) 1 0)))
(define-fun cn () Bool (or closed (= op 4) (= op 5)))
; Observable byte counter as maintained by the host implementation.
(define-fun bytes () Int (+ pb qb))
(define-fun bytesn () Int (ite (= op 5) 0 (ite (= op 4) (- bytes pb) (+ bytes (ite (= op 0) w (ite (or (= op 2) (= op 3)) (- w) 0))))))
(define-fun freeSlots () Int (- n pn qn))
(define-fun freeBytes () Int (- b bytesn))
(define-fun drained () Bool (and cn (= pn 0) (= qn 0) (= bytesn 0)))
; Initialization and induction.
(push)(assert (> n 0))(assert (>= b 7))(assert (> maxSerial 0))(assert (not (inv 0 0 0 0 0 false)))(check-sat)(pop)
(assert (inv p q pb qb serial closed))(assert legal)
(push)(assert (not (inv pn qn pbn qbn sn cn)))(check-sat)(pop)
; Actual aggregate byte counter matches ghost weights.
(push)(assert (distinct bytesn (+ pbn qbn)))(check-sat)(pop)
; Derived credit fields are nonnegative.
(push)(assert (or (< freeSlots 0) (< freeBytes 0)))(check-sat)(pop)
; Commit transfers both kinds of credit without changing either total.
(push)(assert (= op 1))(assert (or (distinct (+ pn qn) (+ p q)) (distinct bytesn bytes)))(check-sat)(pop)
; Close keeps queued work and abort discards all.
(push)(assert (= op 4))(assert (or (distinct qn q) (distinct bytesn qb) (distinct pn 0)))(check-sat)(pop)
(push)(assert (= op 5))(assert (not drained))(check-sat)(pop)
; Closed drained is absorbing; exhaustion and closure fence admission.
(push)(assert closed)(assert (= (+ p q) 0))(assert (not drained))(check-sat)(pop)
(push)(assert (or closed (= serial maxSerial)))(assert (= op 0))(check-sat)(pop)
(push)(assert (or (< sn serial) (> sn maxSerial)))(check-sat)(pop)
; Nonvacuity: reserve, commit, close with queued bytes, final serial.
(push)(assert (= op 0))(check-sat)(pop)
(push)(assert (= op 1))(check-sat)(pop)
(push)(assert (= op 4))(assert (> q 0))(check-sat)(pop)
(push)(assert (= op 0))(assert (= sn maxSerial))(check-sat)(pop)
; Mutants: omit byte refund on close; double debit commit; conflate slot with byte budget.
(push)(assert (= op 4))(assert (> pb 0))(assert (distinct bytes bytesn))(check-sat)(pop)
(push)(assert (= op 1))(assert (distinct (+ bytes w) bytesn))(check-sat)(pop)
; independent state predicate (admission is a no-op here)
(push)(assert (= op 6))(assert (not closed))(assert (< serial maxSerial))(assert (< (+ p q) n))(assert validWeight)(assert (> (+ bytes w) b))(check-sat)(pop)
