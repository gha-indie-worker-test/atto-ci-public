; Reference-only proof of a balanced scalar membership tree's resource bound.
; A nonempty leaf requires a local read, literal and comparison (3 nodes).
; Each internal binary disjunction contributes one additional node.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const l Int)
(declare-const r Int)
(declare-const dl Int)
(declare-const dr Int)
(define-fun cost ((k Int)) Int (- (* 4 k) 1))
(define-fun height ((k Int)) Int (ite (<= k 1) 0 (ite (<= k 2) 1 (ite (<= k 4) 2 (ite (<= k 8) 3 (ite (<= k 16) 4 (ite (<= k 32) 5 6)))))))
(assert (and (<= 1 n) (<= n 64)))
; Base: one equality costs exactly three nodes.
(push)(assert (= n 1))(assert (distinct (cost n) 3))(check-sat)(pop)
; Whole group fits the reference per-group budget.
(push)(assert (> (cost n) 255))(check-sat)(pop)
; Nonempty balanced split and arithmetic preservation.
(assert (> n 1))
(assert (= l (div n 2)))
(assert (= r (- n l)))
(push)(assert (or (< l 1) (< r 1) (>= l n) (>= r n)))(check-sat)(pop)
(push)(assert (distinct (+ 1 (cost l) (cost r)) (cost n)))(check-sat)(pop)
; Induction hypothesis: each child respects its height cap.
(assert (and (<= 0 dl) (<= dl (height l)) (<= 0 dr) (<= dr (height r))))
(define-fun parent-height () Int (+ 1 (ite (> dl dr) dl dr)))
(push)(assert (> parent-height (height n)))(check-sat)(pop)
(push)(assert (> parent-height 6))(check-sat)(pop)
; Mutant: old budget of 256 does not include subject, two arms, choice, binding.
(push)(assert (= n 64))(assert (> (+ (cost n) 5) 256))(check-sat)(pop)
; Mutant: right-skewed chain exceeds the six-edge balanced bound.
(push)(assert (= n 64))(assert (> (- n 1) 6))(check-sat)(pop)
; Mutant: omitted internal disjunction fails node-cost recurrence.
(push)(assert (distinct (+ (cost l) (cost r)) (cost n)))(check-sat)(pop)
