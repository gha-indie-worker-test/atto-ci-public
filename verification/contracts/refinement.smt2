; Finite bitset abstraction, unsigned 64-bit scalar budget.
(set-logic QF_BV)
(define-fun subset ((a (_ BitVec 8)) (b (_ BitVec 8))) Bool
 (= (bvand a b) a))
(declare-const ea (_ BitVec 8))
(declare-const eb (_ BitVec 8))
(declare-const ec (_ BitVec 8))
(declare-const aa (_ BitVec 8))
(declare-const ab (_ BitVec 8))
(declare-const ac (_ BitVec 8))
(declare-const ba (_ BitVec 64))
(declare-const bb (_ BitVec 64))
(declare-const bc (_ BitVec 64))
(assert (and (subset eb ea) (subset ec eb)
 (subset ab aa) (subset ac ab) (bvule bb ba) (bvule bc bb)))
(push)
(assert (not (and (subset ec ea) (subset ac aa) (bvule bc ba))))
(check-sat)
(pop)
; Positive control: premises are satisfiable.
(check-sat)
; Expected: unsat, sat.
