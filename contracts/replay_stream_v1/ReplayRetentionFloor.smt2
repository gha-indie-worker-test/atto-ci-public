; Abstract sequential replay append arithmetic, not implementation or transport verification.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const floor0 Int)
(declare-const ack Int)
(declare-const sent Int)
(declare-const produced Int)
(declare-const n Int)
(declare-const valid Bool)
(declare-const oldByte Int)
(declare-const newByte Int)
(assert (and (<= 1 cap 2097152) (<= 0 floor0 ack sent produced 2147483647)
             (<= (- produced floor0) cap) (<= 1 n 65536)))
(define-fun admit () Bool (and valid (<= n (- 2147483647 produced)) (<= n (- cap (- produced ack)))))
(define-fun produced1 () Int (ite admit (+ produced n) produced))
(define-fun floor1 () Int (ite (and admit (> (- produced1 floor0) cap)) (- produced1 cap) floor0))
; Admitted or denied operations preserve watermark order and signed offset limit.
(push)(assert (not (<= 0 floor1 ack sent produced1 2147483647)))(check-sat)(pop)
; Retained interval remains bounded.
(push)(assert (> (- produced1 floor1) cap))(check-sat)(pop)
; Denied append is neutral.
(push)(assert (not admit))(assert (or (distinct produced1 produced) (distinct floor1 floor0)))(check-sat)(pop)
; Retention floor never moves backwards.
(push)(assert (< floor1 floor0))(check-sat)(pop)
; Every previously unacknowledged offset remains inside retained interval.
(push)(assert (<= ack oldByte))(assert (< oldByte produced))(assert (or (< oldByte floor1) (>= oldByte produced1)))(check-sat)(pop)
; Old unacked and new byte offsets are distinct and less than one ring period apart.
(push)(assert admit)(assert (<= ack oldByte))(assert (< oldByte produced))(assert (<= produced newByte))(assert (< newByte produced1))(assert (or (<= (- newByte oldByte) 0) (>= (- newByte oldByte) cap)))(check-sat)(pop)
; Negative: omit ACK capacity guard and advance floor past ACK.
(push)(assert valid)(assert (<= (+ produced n) 2147483647))(assert (> (- (+ produced n) cap) ack))(check-sat)(pop)
; Negative: omit exhaustion guard while capacity still allows append.
(push)(assert valid)(assert (<= n (- cap (- produced ack))))(assert (> (+ produced n) 2147483647))(check-sat)(pop)
