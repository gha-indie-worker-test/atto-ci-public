; Abstract single allocation, serialized transitions, two distinct live actors.
; Authenticated receipts assumed. Cancellation returns ownership only if sender has room.
; No concurrency, actual allocator, production token authentication or guest proof.
(set-logic QF_LIA)
(declare-const phase Int) ; 0 sender-local, 1 queued, 2 receiver-local
(declare-const epoch Int)
(declare-const receipt Int)
(declare-const op Int) ; 0 send, 1 cancel, 2 deliver, 3 close receiver
(declare-const closed Bool)
(declare-const authenticated Bool)
(declare-const bytes Int)
(declare-const senderOther Int)
(declare-const receiverOther Int)
(declare-const senderCap Int)
(declare-const receiverCap Int)
(define-fun maxEpoch () Int 9223372036854775807)
(define-fun senderCharge ((p Int)) Int (+ senderOther (ite (= p 0) bytes 0)))
(define-fun receiverCharge ((p Int)) Int (+ receiverOther (ite (= p 0) 0 bytes)))
(define-fun inv ((p Int) (e Int)) Bool
  (and (<= 0 p) (<= p 2) (<= 0 e) (<= e maxEpoch)
       (=> (distinct p 0) (> e 0))
       (<= (senderCharge p) senderCap) (<= (receiverCharge p) receiverCap)))
(assert (and (<= 1 bytes) (<= bytes maxEpoch)
             (<= 0 senderOther) (<= 0 receiverOther)
             (<= 0 senderCap) (<= senderCap maxEpoch)
             (<= 0 receiverCap) (<= receiverCap maxEpoch)
             (<= 0 op) (<= op 3) (inv phase epoch)))
(define-fun send () Bool (and (= op 0) (= phase 0) (not closed) authenticated
  (< epoch maxEpoch) (<= bytes (- receiverCap receiverOther))))
(define-fun settle () Bool (and (= phase 1) authenticated (= receipt epoch)))
(define-fun cancel () Bool (and (= op 1) settle (<= bytes (- senderCap senderOther))))
(define-fun deliver () Bool (and (= op 2) settle))
(define-fun close () Bool (and (= op 3) (not closed)))
(define-fun accepted () Bool (or send cancel deliver close))
(define-fun nextPhase () Int (ite send 1 (ite cancel 0 (ite deliver 2 phase))))
(define-fun nextEpoch () Int (ite send (+ epoch 1) epoch))
(define-fun nextClosed () Bool (or closed close))
; 1. Preserve ownership phase, quota and epoch invariant.
(push)(assert (not (inv nextPhase nextEpoch)))(check-sat)(pop)
; 2. One global allocation charge persists across settlement.
(push)(assert (distinct (+ (senderCharge phase) (receiverCharge phase)) (+ (senderCharge nextPhase) (receiverCharge nextPhase))))(check-sat)(pop)
; 3. Reject without changing phase, generation or closure.
(push)(assert (not accepted))(assert (or (distinct phase nextPhase) (distinct epoch nextEpoch) (distinct closed nextClosed)))(check-sat)(pop)
; 4. A successful settlement consumes the queued phase.
(push)(assert (or cancel deliver))(assert (= nextPhase 1))(check-sat)(pop)
; 5. A prior receipt cannot settle any newer generation.
(push)(assert (< receipt epoch))(assert (or cancel deliver))(check-sat)(pop)
; 6. Closed receiver never accepts new messages and remains closed.
(push)(assert closed)(assert (or send (not nextClosed)))(check-sat)(pop)
; 7. Epoch never wraps or decreases.
(push)(assert (or (< nextEpoch epoch) (> nextEpoch maxEpoch)))(check-sat)(pop)
; 8. Cancellation that would exceed sender quota must be rejected.
(push)(assert (= op 1))(assert settle)(assert (> bytes (- senderCap senderOther)))(assert cancel)(check-sat)(pop)
; 9. Missing refund guard can violate sender quota.
(push)(assert (= op 1))(assert settle)(assert (> (senderCharge 0) senderCap))(check-sat)(pop)
; 10. Missing receipt generation check admits a stale cancellation.
(push)(assert (= op 1))(assert (= phase 1))(assert authenticated)(assert (< receipt epoch))(assert (<= bytes (- senderCap senderOther)))(check-sat)(pop)
; 11. Missing queued-phase check can permit duplicate settlement.
(push)(assert (= op 2))(assert (= phase 2))(assert authenticated)(assert (= receipt epoch))(check-sat)(pop)
; 12. Saturation guard removal would overflow the epoch.
(push)(assert (= op 0))(assert (= phase 0))(assert (not closed))(assert authenticated)(assert (= epoch maxEpoch))(assert (<= bytes (- receiverCap receiverOther)))(check-sat)(pop)
; 13-15. Nonvacuity: send, cancel and closed receiver drain.
(push)(assert send)(check-sat)(pop)
(push)(assert cancel)(check-sat)(pop)
(push)(assert closed)(assert deliver)(check-sat)(pop)
