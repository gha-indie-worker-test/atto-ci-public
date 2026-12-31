; One-step induction for three simultaneously staged allocation layouts.
; Arbitrary mathematical integer capacities. Does not model allocator overhead.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const x Int)
(declare-const y Int)
(declare-const z Int)
(assert (and (>= cap 0) (>= a 0) (>= b 0) (>= c 0)
 (or (= x 0) (> x a)) (or (= y 0) (> y b)) (or (= z 0) (> z c))))
(define-fun old () Int (+ a b c))
(define-fun peak () Int (+ old x y z))
(define-fun admitted () Bool (and (<= old cap) (<= (+ x y z) (- cap old))))
(define-fun final () Int (+ (ite (= x 0) a x) (ite (= y 0) b y) (ite (= z 0) c z)))
(assert (<= old cap))
; Subtract-first admission iff entire peak fits.
(push)(assert (distinct admitted (<= peak cap)))(check-sat)(pop)
; Any stage prefix fits, even when prior allocations remain live.
(push)(assert admitted)(assert (or (> (+ old x) cap) (> (+ old x y) cap) (> peak cap)))(check-sat)(pop)
; Commit releases only replaced old capacities.
(push)(assert admitted)(assert (or (> final cap) (< final old)
 (distinct final (- peak (ite (= x 0) 0 a) (ite (= y 0) 0 b) (ite (= z 0) 0 c)))))(check-sat)(pop)
; Rollback releases staged allocations, not old backing.
(push)(assert admitted)(assert (or (distinct (- peak x y z) old) (< (- peak x y z) 0)))(check-sat)(pop)
; Denial leaves old cap intact; no allocation is necessary.
(push)(assert (not admitted))(assert (> old cap))(check-sat)(pop)
; Missing metadata or final-only controls permit oversized peaks.
(push)(assert (<= (+ old x) cap))(assert (> peak cap))(check-sat)(pop)
(push)(assert (<= final cap))(assert (> peak cap))(check-sat)(pop)
; Checking replacements individually misses simultaneous staging.
(push)(assert (and (<= (+ old x) cap) (<= (+ old y) cap) (<= (+ old z) cap) (> peak cap)))(check-sat)(pop)
