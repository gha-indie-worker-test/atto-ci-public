; MODEL_ONLY: two serialized producers, no intervening drain.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const slots Int)
(declare-const used Int)
(declare-const count Int)
(declare-const a Int)
(declare-const b Int)
(assert (and (<= 0 used cap) (<= 0 count slots) (<= 0 a) (<= 0 b)))
(define-fun fits ((u Int) (r Int) (p Int)) Bool
  (and (< r slots) (<= p (- cap u))))
(define-fun first () Bool (fits used count a))
(define-fun u1 () Int (+ used (ite first a 0)))
(define-fun c1 () Int (+ count (ite first 1 0)))
(define-fun second () Bool (fits u1 c1 b))
(define-fun u2 () Int (+ u1 (ite second b 0)))
(define-fun c2 () Int (+ c1 (ite second 1 0)))
; Both successful and rejected steps preserve budgets.
(push)(assert (or (> u2 cap) (> c2 slots) (< u2 used) (< c2 count)))(check-sat)(pop)
; Failure is atomic for the second producer.
(push)(assert (not second))(assert (or (distinct u2 u1) (distinct c2 c1)))(check-sat)(pop)
; Both admitted iff combined bytes and record slots fit.
(push)(assert (distinct (and first second) (and (<= (+ used a b) cap) (<= (+ count 2) slots))))(check-sat)(pop)
; Stale snapshot admission of both producers can oversubscribe bytes.
(push)(assert first)(assert (fits used count b))(assert (> (+ used a b) cap))(check-sat)(pop)
; Omitting record accounting admits zero-byte records beyond the slot quota.
(push)(assert (= a 0))(assert (= count slots))(assert (<= a (- cap used)))(assert (not first))(check-sat)(pop)
; Nonvacuity: exact combined capacity and record limit are admissible.
(push)(assert first)(assert second)(assert (= u2 cap))(assert (= c2 slots))(check-sat)(pop)
