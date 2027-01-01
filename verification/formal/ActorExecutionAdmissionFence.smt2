; Abstract fail-closed admission boundary, not implementation refinement.
(set-logic QF_UF)
(declare-const metadata Bool)
(declare-const packageProof Bool)
(declare-const typedBody Bool)
(declare-const ownership Bool)
(declare-const effects Bool)
(declare-const checkedLowering Bool)
(declare-const liveGeneration Bool)
(define-fun authorized () Bool (and packageProof typedBody ownership effects checkedLowering liveGeneration))
; A metadata witness alone is insufficient even if valid.
(push) (assert metadata) (assert (not checkedLowering)) (assert authorized) (check-sat) (pop)
; Each independent evidence component is mandatory.
(push) (assert authorized) (assert (not packageProof)) (check-sat) (pop)
(push) (assert authorized) (assert (not typedBody)) (check-sat) (pop)
(push) (assert authorized) (assert (not ownership)) (check-sat) (pop)
(push) (assert authorized) (assert (not effects)) (check-sat) (pop)
(push) (assert authorized) (assert (not liveGeneration)) (check-sat) (pop)
; Positive reference control: all execution obligations discharged.
(push) (assert authorized) (check-sat) (pop)
; Mutant: treat metadata as a substitute for lowering.
(push) (assert metadata) (assert (not checkedLowering)) (assert (and packageProof typedBody ownership effects liveGeneration)) (assert (not authorized)) (check-sat) (pop)
; Mutant: erase generation check.
(push) (assert (and packageProof typedBody ownership effects checkedLowering)) (assert (not liveGeneration)) (assert (not authorized)) (check-sat) (pop)
; Mutant: accept metadata without typed body and ownership.
(push) (assert metadata) (assert (not typedBody)) (assert (not ownership)) (assert (not authorized)) (check-sat) (pop)
