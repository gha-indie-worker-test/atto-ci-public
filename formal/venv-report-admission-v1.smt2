(set-logic QF_BV)
(declare-const drift (_ BitVec 12))
(declare-const required (_ BitVec 2))
(declare-const actual (_ BitVec 2))
(declare-const stricter (_ BitVec 2))
(declare-const authentic Bool)
(declare-const enforcement Bool)
(define-fun match-report ((req (_ BitVec 2))) Bool (and (= drift #x000) (= (bvand req actual) req)))
(define-fun launch () Bool (and (match-report required) authentic enforcement))
; No identity drift can be accepted.
(push) (assert (and (match-report required) (not (= drift #x000)))) (check-sat) (pop)
; No required capability can be missing in a matching report.
(push) (assert (and (match-report required) (not (= (bvand required actual) required)))) (check-sat) (pop)
; Strengthening requirements cannot admit a previously rejected report.
(push) (assert (and (= (bvand stricter required) required) (match-report stricter) (not (match-report required)))) (check-sat) (pop)
; Authenticity and enforcement are independent necessary conditions.
(push) (assert (and launch (not authentic))) (check-sat) (pop)
(push) (assert (and launch (not enforcement))) (check-sat) (pop)
; Negative controls: match-only authority, and an omitted identity check.
(push) (assert (and (match-report required) (not authentic) (not enforcement))) (check-sat) (pop)
(push) (assert (and (= (bvand required actual) required) (not (= drift #x000)))) (check-sat) (pop)
