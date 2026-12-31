; Abstract architecture reachability: one arbitrary source, gateway, target.
; r = known bypass, u = reachable unresolved dispatch, a = actual bypass.
; Sound extraction contract: known bypass implies actual; no unknown and no known bypass implies no actual bypass.
(set-logic QF_UF)
(declare-const r Bool)
(declare-const u Bool)
(declare-const a Bool)
(declare-const unrelated Bool)
(define-fun proved () Bool (and (not r) (not u)))
(define-fun refuted () Bool r)
(define-fun uncertified () Bool (and (not r) u))
(assert (=> r a))
(assert (=> (and (not r) (not u)) (not a)))
; Sound proof, sound refutation, exhaustive exclusive outcome partition.
(push) (assert (and proved a)) (check-sat) (pop)
(push) (assert (and refuted (not a))) (check-sat) (pop)
(push) (assert (not (or proved refuted uncertified))) (check-sat) (pop)
(push) (assert (or (and proved refuted) (and proved uncertified) (and refuted uncertified))) (check-sat) (pop)
; Mutant ignores relevant unknowns, and can wrongly certify a real bypass.
(push) (assert (and (not r) u a)) (check-sat) (pop)
; Irrelevant unknowns need not prevent a scoped proof.
(push) (assert (and proved unrelated)) (check-sat) (pop)
; A known bypass still refutes even if other dispatch remains unresolved.
(push) (assert (and refuted u)) (check-sat) (pop)
