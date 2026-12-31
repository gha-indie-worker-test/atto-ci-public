(set-logic QF_BV)
; Four abstract SSA values, arbitrary dependency graph, arbitrary observable roots.
(declare-const roots (_ BitVec 4))
(declare-const d0 (_ BitVec 4))
(declare-const d1 (_ BitVec 4))
(declare-const d2 (_ BitVec 4))
(declare-const d3 (_ BitVec 4))
(declare-const other (_ BitVec 4))
(define-fun step ((m (_ BitVec 4))) (_ BitVec 4)
  (bvor m (bvor (ite (= ((_ extract 0 0) m) #b1) d0 #x0)
    (bvor (ite (= ((_ extract 1 1) m) #b1) d1 #x0)
      (bvor (ite (= ((_ extract 2 2) m) #b1) d2 #x0)
            (ite (= ((_ extract 3 3) m) #b1) d3 #x0))))))
(define-fun subset ((a (_ BitVec 4)) (b (_ BitVec 4))) Bool (= (bvand a b) a))
(define-fun live () (_ BitVec 4) (step (step (step (step roots)))))
; All roots retained, dependency closure, least closed superset.
(push)(assert (not (subset roots live)))(check-sat)(pop)
(push)(assert (distinct (step live) live))(check-sat)(pop)
(push)(assert (subset roots other))(assert (= (step other) other))(assert (not (subset live other)))(check-sat)(pop)
; A single sweep is not sufficient for arbitrary transitive dependencies.
(push)(assert (distinct (step roots) live))(check-sat)(pop)
; A phi with two source operands must retain both (not just a chosen one).
(push)(assert (= roots #x8))(assert (= d3 #x3))(assert (not (subset #x3 live)))(check-sat)(pop)
; Erasing one required source violates closure in this example.
(push)(assert (= roots #x8))(assert (= d3 #x3))(assert (= d0 #x0))(assert (= d1 #x0))(assert (= d2 #x0))
 (assert (distinct (step (bvand live #xe)) (bvand live #xe)))(check-sat)(pop)
; Conditional phi observation: identical retained operands imply equal return.
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const aa (_ BitVec 64))
(declare-const bb (_ BitVec 64))
(declare-const sel Bool)
(push)(assert (= a aa))(assert (= b bb))(assert (distinct (ite sel a b) (ite sel aa bb)))(check-sat)(pop)
(push)(assert (not sel))(assert (= a aa))(assert (distinct b bb))(assert (distinct (ite sel a b) (ite sel aa bb)))(check-sat)(pop)
