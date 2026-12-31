; Abstract flat two-field copy, distinct allocation identities, serialized writes.
; No compiler-refinement, object layout, deep-copy, or memory-model theorem.
(set-logic QF_AUFBV)
(declare-const heap (Array (_ BitVec 33) (_ BitVec 64)))
(declare-const src (_ BitVec 32))
(declare-const dst (_ BitVec 32))
(declare-const third (_ BitVec 32))
(declare-const observed (_ BitVec 32))
(declare-const field (_ BitVec 1))
(declare-const other-field (_ BitVec 1))
(declare-const value (_ BitVec 64))
(assert (distinct src dst third))
(define-fun slot ((root (_ BitVec 32)) (f (_ BitVec 1))) (_ BitVec 33) (concat root f))
(define-fun copy2 ((h (Array (_ BitVec 33) (_ BitVec 64))) (s (_ BitVec 32)) (d (_ BitVec 32))) (Array (_ BitVec 33) (_ BitVec 64))
  (store (store h (slot d #b0) (select h (slot s #b0))) (slot d #b1) (select h (slot s #b1))))
(define-fun copied () (Array (_ BitVec 33) (_ BitVec 64)) (copy2 heap src dst))
(define-fun written () (Array (_ BitVec 33) (_ BitVec 64)) (store copied (slot dst field) value))
(define-fun copied-again () (Array (_ BitVec 33) (_ BitVec 64)) (copy2 written dst third))
; 1. Both destination fields capture the current source snapshot.
(push) (assert (distinct (select copied (slot dst field)) (select heap (slot src field)))) (check-sat) (pop)
; 2. Every root other than the destination preserves all fields.
(push) (assert (distinct observed dst)) (assert (distinct (select copied (slot observed field)) (select heap (slot observed field)))) (check-sat) (pop)
; 3. Updating one destination field does not change the other field.
(push) (assert (distinct field other-field)) (assert (distinct (select written (slot dst other-field)) (select copied (slot dst other-field)))) (check-sat) (pop)
; 4. Updating the copy cannot change any source field.
(push) (assert (distinct (select written (slot src other-field)) (select heap (slot src other-field)))) (check-sat) (pop)
; 5. Third copy reads the updated destination snapshot, not the original.
(push) (assert (distinct (select copied-again (slot third field)) value)) (check-sat) (pop)
; 6. Third copy preserves every non-target root.
(push) (assert (distinct observed third)) (assert (distinct (select copied-again (slot observed other-field)) (select written (slot observed other-field)))) (check-sat) (pop)
; 7. Field-qualified addresses distinguish all distinct root/field pairs.
(push) (assert (or (distinct src observed) (distinct field other-field))) (assert (= (slot src field) (slot observed other-field))) (check-sat) (pop)
; 8. The updated value can differ from the original (nonvacuity).
(push) (assert (distinct value (select heap (slot src field)))) (assert (distinct (select copied-again (slot third field)) (select copied-again (slot src field)))) (check-sat) (pop)
; 9. Mutant: copying only field zero leaves field one unrelated to source.
(push) (assert (distinct (select (store heap (slot dst #b0) (select heap (slot src #b0))) (slot dst #b1)) (select heap (slot src #b1)))) (check-sat) (pop)
; 10. Mutant: root-only key collapses distinct fields.
(define-fun bad-slot ((root (_ BitVec 32)) (f (_ BitVec 1))) (_ BitVec 32) root)
(push) (assert (distinct field other-field)) (assert (= (bad-slot src field) (bad-slot src other-field))) (check-sat) (pop)
; 11. Mutant: third copy from original instead of updated destination.
(push) (assert (distinct value (select heap (slot src field)))) (assert (distinct (select (copy2 written src third) (slot third field)) value)) (check-sat) (pop)
