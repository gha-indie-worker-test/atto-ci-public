; MODEL_ONLY: pointwise lexical cleanup for arbitrary nonnegative scope depth.
; A receipt is associated with one live scope at an authenticated depth.
; No claim about emitted CFG edges, parent/child ordering, or runtime cleanup.
; Expected: unsat unsat unsat unsat unsat sat sat sat.
(set-logic QF_LIA)
(declare-const from Int)
(declare-const mid Int)
(declare-const target Int)
(declare-const depth Int)
(declare-const live Bool)
(assert (and (>= target 0) (<= target mid) (<= mid from)
             (>= depth 0) (<= depth from)))
(define-fun release ((a Int) (b Int) (d Int) (l Bool)) Bool
  (and l (> d b) (<= d a)))
(define-fun first () Bool (release from mid depth live))
(define-fun second () Bool (release mid target depth (and live (not first))))
(define-fun direct () Bool (release from target depth live))
; Partitioned cleanup is equivalent to a direct edge.
(push)
(assert (not (= direct (or first second))))
(check-sat)
(pop)
; No receipt can be released twice by the composed edge.
(push)
(assert (and first second))
(check-sat)
(pop)
; A surviving outer receipt cannot be released.
(push)
(assert (and live (<= depth target) (or first second)))
(check-sat)
(pop)
; Every live receipt in the exited suffix is released exactly once.
(push)
(assert (and live (> depth target)
             (not (= (+ (ite first 1 0) (ite second 1 0)) 1))))
(check-sat)
(pop)
; No-op edges do not release any receipt.
(push)
(assert (= from target))
(assert (or first second))
(check-sat)
(pop)
; Mutant: skip cleanup on the second segment.
(push)
(assert (and direct (not first)))
(check-sat)
(pop)
; Mutant: include the target scope in a cleanup cut.
(push)
(assert (and live (= depth target) (>= depth target) (<= depth from)))
(check-sat)
(pop)
; Mutant: second cleanup rescans the original suffix without consumption.
(push)
(assert (and first (release from target depth live)))
(check-sat)
(pop)
