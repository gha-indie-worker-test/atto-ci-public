; Abstract unsigned 64-bit resource accounting.
; Each query checks a counterexample to an invariant.
; Atomic transitions assumed; not a runtime refinement proof.
(set-logic QF_BV)
(declare-const limit (_ BitVec 64))
(declare-const used (_ BitVec 64))
(declare-const charge (_ BitVec 64))
(assert (bvule used limit))
(push)
(assert (bvule charge (bvsub limit used)))
(assert (or (bvult (bvadd used charge) used)
            (bvugt (bvadd used charge) limit)))
(check-sat) ; unsat
(pop)
(push)
(assert (bvule charge used))
(assert (bvugt (bvsub used charge) used))
(check-sat) ; unsat
(pop)
(push)
(assert (bvule charge (bvsub limit used)))
(assert (distinct (bvsub (bvadd used charge) charge) used))
(check-sat) ; unsat
(pop)
; Positive control: unchecked addition can wrap.
(push)
(assert (bvult (bvadd used charge) used))
(assert (bvule (bvadd used charge) limit))
(check-sat) ; sat
(pop)
; Independent second dimension.
(declare-const limit2 (_ BitVec 64))
(declare-const used2 (_ BitVec 64))
(declare-const charge2 (_ BitVec 64))
(assert (bvule used2 limit2))
(define-fun admitted () Bool
 (and (bvule charge (bvsub limit used))
      (bvule charge2 (bvsub limit2 used2))))
(define-fun next1 () (_ BitVec 64) (ite admitted (bvadd used charge) used))
(define-fun next2 () (_ BitVec 64) (ite admitted (bvadd used2 charge2) used2))
(push)
(assert (or (bvugt next1 limit) (bvugt next2 limit2)))
(check-sat) ; unsat
(pop)
(push)
(assert (not admitted))
(assert (or (distinct next1 used) (distinct next2 used2)))
(check-sat) ; unsat
(pop)
