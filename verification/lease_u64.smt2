; Abstract unsigned 64-bit lease arithmetic; not a runtime refinement.
(set-logic QF_BV)
(declare-const now (_ BitVec 64))
(declare-const watermark (_ BitVec 64))
(declare-const deadline (_ BitVec 64))
(declare-const ttl (_ BitVec 64))
(declare-const epoch (_ BitVec 64))
(declare-const token (_ BitVec 64))
(declare-const proposed (_ BitVec 64))
(declare-const settled Bool)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun top () (_ BitVec 64) #xffffffffffffffff)
(define-fun live () Bool (and (not settled) (bvuge now watermark)))
(define-fun claim () Bool (and live (bvuge now deadline) (bvugt ttl zero) (bvule ttl (bvsub top now)) (bvult epoch top)))
(define-fun complete () Bool (and live (bvult now deadline) (bvugt token zero) (= token epoch)))
(define-fun renew () Bool (and complete (bvugt proposed deadline)))
(define-fun sum () (_ BitVec 64) (bvadd now ttl))
(define-fun next_epoch () (_ BitVec 64) (bvadd epoch one))
; 1: claim produces a strictly future deadline, without unsigned wrap.
(push) (assert (and claim (bvule sum now))) (check-sat) (pop)
; 2: generation strictly increases, with no wrap to zero.
(push) (assert (and claim (bvule next_epoch epoch))) (check-sat) (pop)
; 3: the widened sum fits the original width.
(push) (assert (and claim (= ((_ extract 64 64) (bvadd ((_ zero_extend 1) now) ((_ zero_extend 1) ttl))) #b1))) (check-sat) (pop)
; 4: reclaim and completion are mutually exclusive.
(push) (assert (and claim complete)) (check-sat) (pop)
; 5: expired or wrong-generation completion cannot succeed.
(push) (assert (and complete (or (bvuge now deadline) (distinct token epoch)))) (check-sat) (pop)
; 6: renewal must extend both the deadline and current time.
(push) (assert (and renew (or (bvule proposed deadline) (bvule proposed now)))) (check-sat) (pop)
; 7: clock rollback or settlement forbids any admission.
(push) (assert (and (or claim complete renew) (or settled (bvult now watermark)))) (check-sat) (pop)
; 8: exhausted generation cannot be reclaimed.
(push) (assert (and claim (= epoch top))) (check-sat) (pop)
; 9: positive boundary witness: last representable deadline and generation.
(push) (assert (and claim (= sum top) (= next_epoch top))) (check-sat) (pop)
; 10: renewal to final representable deadline remains possible.
(push) (assert (and renew (= proposed top))) (check-sat) (pop)
; 11: negative control: remove overflow guard, wrapped deadline admitted.
(push) (assert (and live (bvuge now deadline) (bvugt ttl zero) (bvult epoch top) (bvule sum now))) (check-sat) (pop)
; 12: negative control: remove generation guard, wrapping generation admitted.
(push) (assert (and live (bvuge now deadline) (bvugt ttl zero) (bvule ttl (bvsub top now)) (= epoch top) (= next_epoch zero))) (check-sat) (pop)
; 13: negative control: allow completion at equality.
(push) (assert (and live (bvule now deadline) (bvugt token zero) (= token epoch) (= now deadline))) (check-sat) (pop)
