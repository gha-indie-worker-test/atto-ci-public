; Logical guest call nesting for a finite sequential closed call DAG.
; Depth below current frame excludes current frame, args run before callee.
; Integers abstract exact nonnegative frame counts, not machine stack bytes.
(set-logic QF_LIA)
(declare-const arg Int)
(declare-const callee Int)
(declare-const left Int)
(declare-const right Int)
(declare-const budget Int)
(assert (>= arg 0))
(assert (>= callee 1))
(assert (>= left 0))
(assert (>= right 0))
(assert (>= budget 0))
(define-fun mx ((a Int) (b Int)) Int (ite (>= a b) a b))
(define-fun below () Int (mx arg callee))
(define-fun root () Int (+ 1 below))
; Bound covers both sequential phases.
(push) (assert (or (< root (+ 1 arg)) (< root (+ 1 callee)))) (check-sat) (pop)
; Least upper bound: no smaller root bound covers both phases.
(push) (assert (< budget root)) (assert (>= budget (+ 1 arg))) (assert (>= budget (+ 1 callee))) (check-sat) (pop)
; Budget test equivalent to separate checks for each phase.
(push) (assert (not (= (<= root budget) (and (<= (+ 1 arg) budget) (<= (+ 1 callee) budget))))) (check-sat) (pop)
; Sequential binary expressions combine by max, not accumulation.
(push) (assert (not (= (<= (+ 1 (mx left right)) budget) (and (<= (+ 1 left) budget) (<= (+ 1 right) budget))))) (check-sat) (pop)
; Combining locals/result in different groups preserves the maximum.
(push) (assert (not (= (mx (mx arg left) right) (mx arg (mx left right))))) (check-sat) (pop)
; Mutation: omit the current frame (unsafe undercount).
(push) (assert (= budget below)) (assert (< budget root)) (check-sat) (pop)
; Mutation: ignore argument calls (unsafe undercount).
(push) (assert (> arg callee)) (assert (= budget (+ 1 callee))) (assert (< budget root)) (check-sat) (pop)
; Mutation: sum sequential phases (strict overestimate).
(push) (assert (> arg 0)) (assert (> (+ 1 arg callee) root)) (check-sat) (pop)
