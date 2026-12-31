(set-logic QF_BV)
; Abstract selected-identity snapshot and receipt coverage. No cryptographic claim.
(declare-const selected (_ BitVec 256))
(declare-const replacement (_ BitVec 256))
(declare-const receipt_identity (_ BitVec 256))
(declare-const old_coverage (_ BitVec 112))
(declare-const cell (_ BitVec 7))
(declare-const qualified Bool)
(define-fun rotated () Bool (distinct selected replacement))
(define-fun retained () (_ BitVec 112) (ite rotated (_ bv0 112) old_coverage))
(define-fun admit () Bool (and qualified (= receipt_identity replacement) (bvult cell (_ bv112 7))))
(define-fun mask () (_ BitVec 112) (bvshl (_ bv1 112) ((_ zero_extend 105) cell)))
(define-fun next () (_ BitVec 112) (ite admit (bvor retained mask) retained))
; Rotation invalidates every old coverage bit.
(push) (assert (and rotated (distinct retained (_ bv0 112)))) (check-sat) (pop)
; Receipts for the previous identity cannot be admitted after rotation.
(push) (assert (and rotated (= receipt_identity selected) admit)) (check-sat) (pop)
; No old cell can survive rotation without a new receipt for that cell.
(push) (assert (and rotated (not admit) (distinct next (_ bv0 112)))) (check-sat) (pop)
(push) (assert (and rotated admit (distinct next mask))) (check-sat) (pop)
; Without rotation, valid receipts only add bits; invalid receipts leave state alone.
(push) (assert (and (not rotated) (distinct (bvand next old_coverage) old_coverage))) (check-sat) (pop)
(push) (assert (and (not rotated) (not admit) (distinct next old_coverage))) (check-sat) (pop)
; An out-of-range cell never counts.
(push) (assert (and (bvuge cell (_ bv112 7)) admit)) (check-sat) (pop)
; Replaying an already counted receipt under the same identity is idempotent.
(push) (assert (and admit (distinct (bvor next mask) next))) (check-sat) (pop)
; Reachability and two negative controls.
(push) (assert (and rotated admit (distinct next (_ bv0 112)))) (check-sat) (pop)
(push) (assert (and rotated (= receipt_identity selected) qualified (bvult cell (_ bv112 7)))) (check-sat) (pop)
(push) (assert (and rotated (distinct old_coverage (_ bv0 112)))) (check-sat) (pop)
