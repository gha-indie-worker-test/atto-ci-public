; Candidate refinement for the abstract publication model. One reusable slot.
; A grant identifies an epoch. Validation additionally identifies a revision.
; No stale handle may be refreshed in place. At capacity reject the action,
; preserving the entire state. Cleanup can still retire the last owner.
; The surrounding protocol must persist counters atomically across recovery.
; Expected: unsat unsat unsat unsat sat sat sat sat
(set-logic QF_BV)
(define-sort U () (_ BitVec 64))
(define-fun zero () U (_ bv0 64))
(define-fun one () U (_ bv1 64))
(define-fun top () U (bvnot zero))
(declare-const e U)
(declare-const r U)
(declare-const oldE U)
(declare-const oldR U)
(declare-const closed Bool)
(declare-const restart Bool)
(define-fun admitted () Bool
  (ite restart (and closed (bvult e top)) (and (not closed) (bvult r top))))
(define-fun newE () U (ite (and admitted restart) (bvadd e one) e))
(define-fun newR () U (ite admitted (ite restart zero (bvadd r one)) r))
(define-fun earlier ((a U) (b U) (c U) (d U)) Bool
  (or (bvult a c) (and (= a c) (bvult b d))))
(assert (distinct e zero))
; Strict lexicographic growth is inductive over accepted operations.
(push 1)
(assert admitted)
(assert (not (earlier e r newE newR)))
(check-sat)
(pop 1)
; An arbitrary historical stamp remains stale even through revision reset.
(push 1)
(assert (earlier oldE oldR e r))
(assert (not (earlier oldE oldR newE newR)))
(check-sat)
(pop 1)
; A failed mutation or restart must not partially change either identity.
(push 1)
(assert (not admitted))
(assert (or (distinct e newE) (distinct r newR)))
(check-sat)
(pop 1)
; A restart cannot revalidate any grant from the current or a prior epoch.
(push 1)
(assert (and restart admitted (bvule oldE e) (= oldE newE)))
(check-sat)
(pop 1)
; Witness the last permitted increment of each counter.
(push 1)
(assert (and admitted restart (= newE top) (= r top) (= newR zero)))
(check-sat)
(pop 1)
(push 1)
(assert (and admitted (not restart) (= newR top)))
(check-sat)
(pop 1)
; Mutants. An unchecked increment can alias an earlier revision. A stamp
; that omits the epoch aliases a pre-restart proof when revision resets.
(push 1)
(assert (and (not closed) (= r top) (= oldE e) (bvult oldR r)
             (= oldR (bvadd r one))))
(check-sat)
(pop 1)
(push 1)
(assert (and restart admitted (= oldE e) (bvult oldR r) (= oldR newR)))
(check-sat)
(pop 1)
