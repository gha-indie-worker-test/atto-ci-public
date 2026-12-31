(set-logic QF_BV)
; Abstract atomic compare-and-swap activation; 64-bit monotonic generation.
(declare-const generation (_ BitVec 64))
(declare-const observed (_ BitVec 64))
(declare-const active_identity (_ BitVec 256))
(declare-const requested_identity (_ BitVec 256))
(declare-const receipt_identity (_ BitVec 256))
(declare-const receipt_generation (_ BitVec 64))
(declare-const qualified Bool)
(define-fun can_activate () Bool (and qualified (= observed generation) (= receipt_generation generation) (= receipt_identity requested_identity) (distinct generation #xffffffffffffffff)))
(define-fun next_generation () (_ BitVec 64) (ite can_activate (bvadd generation (_ bv1 64)) generation))
(define-fun next_identity () (_ BitVec 256) (ite can_activate requested_identity active_identity))
; Denials preserve both state components.
(push) (assert (and (not can_activate) (or (distinct next_generation generation) (distinct next_identity active_identity)))) (check-sat) (pop)
; Exact generation, identity and independent qualification are necessary.
(push) (assert (and can_activate (distinct observed generation))) (check-sat) (pop)
(push) (assert (and can_activate (distinct receipt_generation generation))) (check-sat) (pop)
(push) (assert (and can_activate (distinct receipt_identity requested_identity))) (check-sat) (pop)
(push) (assert (and can_activate (not qualified))) (check-sat) (pop)
; No rollover; accepted publication strictly advances generation.
(push) (assert (and can_activate (bvule next_generation generation))) (check-sat) (pop)
(push) (assert (and (= generation #xffffffffffffffff) can_activate)) (check-sat) (pop)
; Two contenders prepared against the same generation cannot both commit.
(declare-const second_qualified Bool)
(declare-const second_receipt_identity (_ BitVec 256))
(declare-const second_requested_identity (_ BitVec 256))
(define-fun second_can_activate () Bool (and second_qualified (= observed next_generation) (= receipt_generation next_generation) (= second_receipt_identity second_requested_identity) (distinct next_generation #xffffffffffffffff)))
(push) (assert (and can_activate second_can_activate)) (check-sat) (pop)
; A matching receipt publishes only its requested identity.
(push) (assert (and can_activate (distinct next_identity requested_identity))) (check-sat) (pop)
; Reachability and omitted-generation / omitted-overflow guard controls.
(push) (assert can_activate) (check-sat) (pop)
(push) (assert (and qualified (= receipt_identity requested_identity) (distinct observed generation))) (check-sat) (pop)
(push) (assert (and (= generation #xffffffffffffffff) (= (bvadd generation (_ bv1 64)) (_ bv0 64)))) (check-sat) (pop)
