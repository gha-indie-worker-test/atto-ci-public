; HOST_MODEL_ONLY: two-word publication with a reverse acknowledgement.
; Abstract sequential events assume synchronized visibility (release/acquire or SC),
; exclusive producer/consumer roles, and no concurrent writes outside this protocol.
; Not a proof of the JMM, C++/JS/Wasm memory models, compiler lowering, or liveness.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const r1 Int)
(declare-const r0 Int)
(declare-const p Int)
(declare-const w1 Int)
(declare-const w0 Int)
(declare-const op Int)
(define-fun MAX () Int 9223372036854775807)
; Each counter is the version of its latest completed event. At most one
; unacknowledged version may exist; the two word operations are separate events.
(define-fun inv ((aa Int) (rr1 Int) (rr0 Int) (pp Int) (ww1 Int) (ww0 Int)) Bool
  (and (<= 0 aa rr1 rr0 pp ww1 ww0 (+ aa 1)) (<= ww0 MAX)))
; Base case.
(push)(assert (not (inv 0 0 0 0 0 0)))(check-sat)(pop)
(assert (inv a r1 r0 p w1 w0))
(define-fun write0 () Bool (and (= op 0) (= w0 a) (< a MAX)))
(define-fun write1 () Bool (and (= op 1) (= w0 (+ a 1)) (= w1 a)))
(define-fun publish () Bool (and (= op 2) (= w1 (+ a 1)) (= p a)))
(define-fun read0 () Bool (and (= op 3) (= p (+ a 1)) (= r0 a)))
(define-fun read1 () Bool (and (= op 4) (= r0 (+ a 1)) (= r1 a)))
(define-fun ack () Bool (and (= op 5) (= r1 (+ a 1))))
(define-fun enabled () Bool (or write0 write1 publish read0 read1 ack))
(define-fun na () Int (ite ack (+ a 1) a))
(define-fun nr1 () Int (ite read1 (+ r1 1) r1))
(define-fun nr0 () Int (ite read0 (+ r0 1) r0))
(define-fun np () Int (ite publish (+ p 1) p))
(define-fun nw1 () Int (ite write1 (+ w1 1) w1))
(define-fun nw0 () Int (ite write0 (+ w0 1) w0))
; Inductive preservation for every enabled or rejected event.
(push)(assert (not (inv na nr1 nr0 np nw1 nw0)))(check-sat)(pop)
; A denied event cannot modify a version.
(push)(assert (and (not enabled) (or (distinct a na) (distinct r1 nr1) (distinct r0 nr0) (distinct p np) (distinct w1 nw1) (distinct w0 nw0))))(check-sat)(pop)
; Neither word can be overwritten while a published version remains unacknowledged.
(push)(assert (and (or write0 write1) (distinct p a)))(check-sat)(pop)
; Publication follows both complete writes of the same version.
(push)(assert (and publish (or (distinct w0 (+ p 1)) (distinct w1 (+ p 1)))))(check-sat)(pop)
; Both reads observe the published version under the abstract visibility premise.
(push)(assert (and read0 (distinct w0 p)))(check-sat)(pop)
(push)(assert (and read1 (distinct w1 p)))(check-sat)(pop)
; Acknowledgement follows both reads and their corresponding publication.
(push)(assert (and ack (or (distinct r0 (+ a 1)) (distinct r1 (+ a 1)) (distinct p (+ a 1)))))(check-sat)(pop)
; The read/write phase cannot advance past signed i64 capacity.
(push)(assert (and (= a MAX) enabled))(check-sat)(pop)
(push)(assert (or (> nw0 MAX) (> nw1 MAX) (> np MAX) (> nr0 MAX) (> nr1 MAX) (> na MAX)))(check-sat)(pop)
; Six reachability controls: all protocol stages are enabled in valid states.
(push)(assert write0)(check-sat)(pop)
(push)(assert write1)(check-sat)(pop)
(push)(assert publish)(check-sat)(pop)
(push)(assert read0)(check-sat)(pop)
(push)(assert read1)(check-sat)(pop)
(push)(assert ack)(check-sat)(pop)
; Five weakened-guard witnesses (each violates the same invariant).
; Premature second word write, before the first.
(push)(assert (= w0 a))(assert (< a MAX))(assert (not (inv a r1 r0 p (+ w1 1) w0)))(check-sat)(pop)
; Publish after only one of the two words has been written.
(push)(assert (= w0 (+ a 1)))(assert (= w1 a))(assert (not (inv a r1 r0 (+ p 1) w1 w0)))(check-sat)(pop)
; Read before publication.
(push)(assert (= p a))(assert (not (inv a r1 (+ r0 1) p w1 w0)))(check-sat)(pop)
; Acknowledge after the first read only.
(push)(assert (= r0 (+ a 1)))(assert (= r1 a))(assert (not (inv (+ a 1) r1 r0 p w1 w0)))(check-sat)(pop)
; Overwrite first word before the prior publication has been acknowledged.
(push)(assert (= p (+ a 1)))(assert (< w0 MAX))(assert (not (inv a r1 r0 p w1 (+ w0 1))))(check-sat)(pop)
