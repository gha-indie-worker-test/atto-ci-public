; Mathematical nonnegative work units for a finite acyclic scalar MIR.
; These are abstract arithmetic obligations, not proof of actual Java lowering,
; DAG traversal, runtime duration, feasible-path exactness, or physical bytes.
(set-logic QF_LIA)
(declare-const B Int)
(declare-const x Int)
(declare-const y Int)
(declare-const p Int)
(declare-const a Int)
(declare-const b Int)
(declare-const d Int)
(declare-const e Int)
(declare-const D Int)
(assert (and (>= B 0) (>= x 0) (>= y 0) (>= p 0) (>= a 0) (>= b 0) (>= d 1) (>= e 1) (>= D 1)))
(define-fun mx ((v Int) (w Int)) Int (ite (>= v w) v w))
(define-fun satcap ((v Int)) Int (ite (> v B) (+ B 1) v))
(define-fun add-ok ((v Int) (w Int)) Bool (and (<= v B) (<= w (- B v))))
(define-fun branch-work () Int (+ 2 p (mx a b)))
; 1. Guard equivalence over arbitrary nonnegative mathematical integers.
(push)(assert (distinct (add-ok x y) (<= (+ x y) B)))(check-sat)(pop)
; 2. Saturating addition is homomorphic with cap B+1.
(push)(assert (distinct (satcap (+ x y)) (satcap (+ (satcap x) (satcap y)))))(check-sat)(pop)
; 3. Saturating maximum is homomorphic.
(push)(assert (distinct (satcap (mx x y)) (mx (satcap x) (satcap y))))(check-sat)(pop)
; 4. The cutoff decision survives saturation.
(push)(assert (distinct (<= (satcap x) B) (<= x B)))(check-sat)(pop)
; 5. A two-arm terminal branch bounds either abstract arm.
(push)(assert (or (> (+ 2 p a) branch-work) (> (+ 2 p b) branch-work)))(check-sat)(pop)
; 6. The abstract max is attained by one arm (not necessarily a feasible concrete path).
(push)(assert (and (distinct branch-work (+ 2 p a)) (distinct branch-work (+ 2 p b))))(check-sat)(pop)
; 7. Saturation commutes with the whole branch recurrence.
(push)(assert (distinct (satcap branch-work) (satcap (+ (satcap 2) (satcap p) (mx (satcap a) (satcap b))))))(check-sat)(pop)
; 8. Checked accumulation of invocation, prefix, branch and maximum arm is equivalent.
(push)(assert (distinct (and (add-ok 1 p) (add-ok (+ 1 p) 1) (add-ok (+ 2 p) (mx a b))) (<= branch-work B)))(check-sat)(pop)
; 9. Depth cutoff preserves both prefix and call contribution.
(push)(assert (distinct (<= (mx d (+ 1 e)) D) (and (<= d D) (<= (+ 1 e) D))))(check-sat)(pop)
; 10. Repeated calls cannot be charged only once if callee has positive work.
(push)(assert (> x 0))(assert (<= (+ p (* 2 x)) (+ p x)))(check-sat)(pop)
; 11. Nonnegative admitted work cannot overflow signed i64 if B is representable.
(push)(assert (<= B 9223372036854775807))(assert (add-ok x y))(assert (> (+ x y) 9223372036854775807))(check-sat)(pop)
; SAT controls: exact fit, omitted branch, summing arms, minimum arm, duplicate call, omitted depth.
(push)(assert (= B 65536))(assert (= (+ x y) B))(assert (add-ok x y))(check-sat)(pop)
(push)(assert (= B 65536))(assert (<= (+ 1 p (mx a b)) B))(assert (> branch-work B))(check-sat)(pop)
(push)(assert (= B 65536))(assert (<= branch-work B))(assert (> (+ 2 p a b) B))(check-sat)(pop)
(push)(assert (= B 65536))(assert (<= (+ 2 p (ite (<= a b) a b)) B))(assert (> branch-work B))(check-sat)(pop)
(push)(assert (= B 65536))(assert (<= (+ p x) B))(assert (> (+ p (* 2 x)) B))(check-sat)(pop)
(push)(assert (= D 16))(assert (<= (mx d e) D))(assert (> (mx d (+ 1 e)) D))(check-sat)(pop)
