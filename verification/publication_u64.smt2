; Abstract versioned atomic publication, no concrete memory-order claim.
(set-logic QF_BV)
(declare-const current (_ BitVec 64))
(declare-const observed (_ BitVec 64))
(declare-const old_payload (_ BitVec 64))
(declare-const proposed_payload (_ BitVec 64))
(declare-const valid Bool)
(define-fun maxv () (_ BitVec 64) #xffffffffffffffff)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun admit () Bool (and valid (= observed current) (bvult current maxv)))
(define-fun next_version () (_ BitVec 64) (ite admit (bvadd current one) current))
(define-fun next_payload () (_ BitVec 64) (ite admit proposed_payload old_payload))
; No wrap, strictly monotone accepted publication, immutable rejection.
(push) (assert (and admit (bvule next_version current))) (check-sat) (pop)
(push) (assert (bvult next_version current)) (check-sat) (pop)
(push) (assert (and (not admit) (or (distinct next_version current) (distinct next_payload old_payload)))) (check-sat) (pop)
(push) (assert (and admit (distinct observed current))) (check-sat) (pop)
(push) (assert (and admit (= current maxv))) (check-sat) (pop)
(push) (assert (and admit (distinct next_payload proposed_payload))) (check-sat) (pop)
; Arbitrary earlier stamp lower than current cannot match after an operation.
(push) (assert (and (bvult observed current) (= observed next_version))) (check-sat) (pop)
; Last available version and exhausted rejection are reachable as abstract witnesses.
(push) (assert (and admit (= next_version maxv))) (check-sat) (pop)
(push) (assert (and valid (= observed current) (= current maxv) (not admit))) (check-sat) (pop)
; Mutants: unguarded wrap, stale commit, nonadvancing accepted version.
(push) (assert (and valid (= observed current) (= current maxv) (bvult (bvadd current one) current))) (check-sat) (pop)
(push) (assert (and valid (bvult current maxv) (distinct observed current))) (check-sat) (pop)
(push) (assert (and admit (= observed current))) (check-sat) (pop)
