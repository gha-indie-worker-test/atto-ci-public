; Host reference: serialized admission/accounting, one selected DATA reservation
; and a single dedicated CONTROL slot. Other DATA bytes/count are fixed in this step.
; Charged bytes include queued and in-flight DATA until physical completion.
; No allocator, scheduler fairness, authentication or memory-ordering proof.
(set-logic QF_LIA)
(declare-const dataCap Int)
(declare-const controlCap Int)
(declare-const countCap Int)
(declare-const otherBytes Int)
(declare-const otherCount Int)
(declare-const weight Int)
(declare-const controlWeight Int)
(declare-const data Int) ; 0 absent, 1 queued, 2 in flight
(declare-const control Int) ; 0 absent, 1 queued, 2 in flight
(declare-const op Int) ; 0 admit DATA, 1 start DATA, 2 complete DATA,
                      ; 3 admit CONTROL, 4 start CONTROL, 5 complete CONTROL
(declare-const authorized Bool)
(declare-const completed Bool)
(define-fun MAX () Int 9223372036854775807)
(assert (and (<= 1 dataCap MAX) (<= 1 controlCap MAX)
  (<= (+ dataCap controlCap) MAX) (<= 1 countCap MAX)
  (<= 0 otherBytes dataCap) (<= 0 otherCount countCap)
  (<= 1 weight MAX) (<= 1 controlWeight MAX)))
(define-fun bytes ((d Int)) Int (+ otherBytes (ite (= d 0) 0 weight)))
(define-fun count ((d Int)) Int (+ otherCount (ite (= d 0) 0 1)))
(define-fun cbytes ((c Int)) Int (ite (= c 0) 0 controlWeight))
(define-fun inv ((d Int) (c Int)) Bool
  (and (<= 0 d 2) (<= 0 c 2)
       (<= 0 (bytes d) dataCap) (<= 0 (count d) countCap)
       (<= 0 (cbytes c) controlCap)
       (not (and (= d 2) (= c 2)))))
(assert (inv data control))
(define-fun admitData () Bool (and authorized (= op 0) (= data 0)
  (< (count data) countCap) (<= weight (- dataCap (bytes data)))))
(define-fun startData () Bool (and authorized (= op 1) (= data 1) (= control 0)))
(define-fun completeData () Bool (and authorized completed (= op 2) (= data 2)))
(define-fun admitControl () Bool (and authorized (= op 3) (= control 0) (<= controlWeight controlCap)))
(define-fun startControl () Bool (and authorized (= op 4) (= control 1) (distinct data 2)))
(define-fun completeControl () Bool (and authorized completed (= op 5) (= control 2)))
(define-fun nextData () Int (ite admitData 1 (ite startData 2 (ite completeData 0 data))))
(define-fun nextControl () Int (ite admitControl 1 (ite startControl 2 (ite completeControl 0 control))))
(define-fun enabled () Bool (or admitData startData completeData admitControl startControl completeControl))
; Base and inductive preservation.
(push)(assert (not (inv 0 0)))(check-sat)(pop)
(push)(assert (not (inv nextData nextControl)))(check-sat)(pop)
; Denial never changes either lane.
(push)(assert (and (not enabled) (or (distinct data nextData) (distinct control nextControl))))(check-sat)(pop)
; DATA charge cannot decrease until physical completion.
(push)(assert (and (< (bytes nextData) (bytes data)) (not completeData)))(check-sat)(pop)
; CONTROL charge cannot decrease until physical completion.
(push)(assert (and (< (cbytes nextControl) (cbytes control)) (not completeControl)))(check-sat)(pop)
; A queued or running CONTROL prevents starting another DATA turn.
(push)(assert (and (distinct control 0) startData))(check-sat)(pop)
; DATA pressure cannot block a valid, separately reserved CONTROL admission.
(push)(assert (and authorized (= op 3) (= control 0) (<= controlWeight controlCap) (not admitControl)))(check-sat)(pop)
; The total arithmetic is representable in signed 64-bit.
(push)(assert (> (+ (bytes nextData) (cbytes nextControl)) MAX))(check-sat)(pop)
; Neither lane starts another turn while the other is in flight.
(push)(assert (or (and (= control 2) startData) (and (= data 2) startControl)))(check-sat)(pop)
; Reachability: DATA byte and count caps full, CONTROL still admissible.
(push)(assert (and (= (bytes data) dataCap) (= (count data) countCap) admitControl))(check-sat)(pop)
; Reachability: admit DATA exactly to both limits.
(push)(assert (and admitData (= (bytes nextData) dataCap) (= (count nextData) countCap)))(check-sat)(pop)
; Mutant: count-only admission violates the byte cap.
(push)(assert (and authorized (= op 0) (= data 0) (< (count data) countCap) (> (+ (bytes data) weight) dataCap)))(check-sat)(pop)
; Mutant: early refund at dequeue violates conservation.
(push)(assert (and startData (< (bytes 0) (bytes data))))(check-sat)(pop)
; Mutant: CONTROL charged to the exhausted DATA budget would deny valid CONTROL.
(push)(assert (and admitControl (= (bytes data) dataCap) (> (+ (bytes data) controlWeight) dataCap)))(check-sat)(pop)
; Mutant: omitting priority guard admits a DATA turn while CONTROL is queued.
(push)(assert (and authorized (= op 1) (= data 1) (= control 1) (not startData)))(check-sat)(pop)
