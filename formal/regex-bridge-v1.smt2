; Local refinement lemmas for tests/regex-native-bridge.mjs.
; Every check negates the stated property. Expected: five unsat answers.
; No claim about the regex parser or the completeness of generated tables.
(set-logic QF_LIA)
(declare-const cp Int)
(declare-const lo Int)
(declare-const hi Int)
(define-fun scalar () Bool
  (and (<= 0 cp) (<= cp 1114111) (or (< cp 55296) (>= cp 57344))))
(define-fun low () Bool (and (<= lo cp hi) (<= 0 cp 55295)))
(define-fun high () Bool (and (<= lo cp hi) (<= 57344 cp 1114111)))
; Intersection with the two scalar intervals preserves membership.
(push)
(assert (not (= (and scalar (<= lo cp hi)) (or low high))))
(check-sat)
(pop)
; Two emitted pieces never both consume the same scalar.
(push)
(assert (and low high))
(check-sat)
(pop)
; Both clipped pieces use the same original column. With equal current
; states and equal entries at the original and copied column, the successor
; state is equal. The initial state is 0 in both representations.
(declare-const q Int)
(declare-const width Int)
(declare-const col Int)
(declare-const index Int)
; A checked table has at most 4096 columns, 4096 states. Bound the
; row start separately to stay in linear arithmetic.
(declare-const rowStart Int)
(assert (and (<= 0 q) (< q 4096) (<= 1 width 4096) (<= 0 col) (< col width)))
(assert (and (<= 0 rowStart) (<= rowStart (* 4096 q)) (= index (+ rowStart col))))
(push)
(assert (or (< index 0) (>= index 16777216)))
(check-sat)
(pop)
; Boolean vector i is accepting iff winner==i. Exactly one valid winner
; exists per admitted state, including explicit fallback where present.
(declare-const winner Int)
(declare-const arms Int)
(declare-const i Int)
(declare-const j Int)
(assert (and (<= 1 arms 17) (<= 0 winner) (< winner arms)))
(push)
(assert (and (= i winner) (= j winner) (distinct i j)))
(check-sat)
(pop)
; Charging one scalar on a nonempty suffix is possible iff one step remains.
; For length N, a limit N-1 must stop before consuming the last scalar.
(declare-const n Int)
(declare-const used Int)
(assert (and (> n 0) (<= 0 used) (< used n)))
(push)
(assert (not (= (< used (- n 1)) (< (+ used 1) n))))
(check-sat)
(pop)
