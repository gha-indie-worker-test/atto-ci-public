; Pure checked addition of already-evaluated i64 operands; no effect reordering.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(define-fun lo () Int (- 9223372036854775808))
(define-fun hi () Int 9223372036854775807)
(define-fun fits ((x Int)) Bool (and (<= lo x) (<= x hi)))
(assert (and (fits a) (fits b) (fits c)))
(define-fun ab () Int (+ a b))
(define-fun bc () Int (+ b c))
(define-fun total () Int (+ a b c))
(define-fun left-ok () Bool (and (fits ab) (fits total)))
(define-fun right-ok () Bool (and (fits bc) (fits total)))
; Equal admission iff the total overflows or both partial sums agree on admission.
(push)(assert (distinct (= left-ok right-ok) (or (not (fits total)) (= (fits ab) (fits bc)))))(check-sat)(pop)
; Both groupings agree when all inputs are nonnegative or all are nonpositive.
(push)(assert (or (and (>= a 0) (>= b 0) (>= c 0)) (and (<= a 0) (<= b 0) (<= c 0))))(assert (distinct left-ok right-ok))(check-sat)(pop)
; Both groupings agree if both partial sums are representable.
(push)(assert (and (fits ab) (fits bc)))(assert (distinct left-ok right-ok))(check-sat)(pop)
; Even with equal admission, successful values must agree.
(push)(assert (and left-ok right-ok))(assert (distinct (+ ab c) (+ a bc)))(check-sat)(pop)
; Mutation: unconditional reassociation may remove overflow.
(push)(assert (and (= a hi) (= b 1) (= c (- 1))))(assert (and (not left-ok) right-ok))(check-sat)(pop)
; Mutation: unconditional reassociation may introduce overflow.
(push)(assert (and (= a (- 1)) (= b 1) (= c hi)))(assert (and left-ok (not right-ok)))(check-sat)(pop)
