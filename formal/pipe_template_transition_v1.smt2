; Abstract transition invariants for the v1 scanner, not source-code verification.
; Inductive preconditions abstract the actual matching/recursive call results.
; Every query asks for a counterexample to a stated invariant.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const i Int)
(declare-const j Int)
(declare-const tag Int)
(declare-const kind Int)
(declare-const out Int)
(declare-const out2 Int)
(declare-const hole-end Int)
; kind: 0 copy, 1 escape, 2 escaped close, 3 completed hole, 4 closing delimiter.
(assert (and (<= 0 i) (< i n) (<= 0 tag) (<= tag 64) (<= 0 out) (<= out i)))
(assert (or
  (and (= kind 0) (= j (+ i 1)) (= out2 (+ out 1)))
  (and (= kind 1) (= j (+ i 2)) (= out2 (+ out 1)))
  (and (= kind 2) (> tag 0) (= j (+ i tag 2)) (= out2 (+ out tag 1)))
  (and (= kind 3) (>= hole-end (+ i 2)) (= j (+ hole-end 1)) (= out2 out))
  (and (= kind 4) (= j (+ i tag 1)) (= out2 out))))
(assert (<= j n))
; 1. Every successful transition strictly decreases remaining source length.
(push)
(assert (not (< (- n j) (- n i))))
(check-sat)
(pop)
; 2. The cursor remains inside the admitted source extent.
(push)
(assert (not (and (<= 0 j) (<= j n))))
(check-sat)
(pop)
; 3. Static decoded text cannot grow faster than consumed source.
(push)
(assert (not (and (<= 0 out2) (<= out2 j) (<= (- out2 out) (- j i)))))
(check-sat)
(pop)
; 4. Exact close consumes only the tag and pipe; trailing source is untouched.
(push)
(assert (= kind 4))
(assert (not (= (- j i) (+ tag 1))))
(check-sat)
(pop)
; 5. A successful hole resumes strictly after its matching right brace.
(push)
(assert (= kind 3))
(assert (not (and (> j hole-end) (>= (- j i) 3))))
(check-sat)
(pop)
; 6. Recursion and hole admission preserve shared limits, assuming checked guards.
(declare-const depth Int)
(declare-const holes Int)
(push)
(assert (and (<= 0 depth) (< depth 32) (<= 0 holes) (< holes 1024)))
(assert (not (and (<= 1 (+ depth 1)) (<= (+ depth 1) 32) (<= 1 (+ holes 1)) (<= (+ holes 1) 1024))))
(check-sat)
(pop)
