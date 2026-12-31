(set-logic QF_BV)
; Abstract exact identity tuples. Equality is not a cryptographic proof.
(declare-const current_tree (_ BitVec 160))
(declare-const receipt_tree (_ BitVec 160))
(declare-const current_artifact (_ BitVec 256))
(declare-const receipt_artifact (_ BitVec 256))
(declare-const current_lock (_ BitVec 256))
(declare-const receipt_lock (_ BitVec 256))
(declare-const report_matches Bool)
(declare-const authenticated Bool)
(declare-const enforced Bool)
(declare-const executed Bool)
(declare-const caller_claims_ready Bool)
(define-fun bound () Bool (and (= current_tree receipt_tree) (= current_artifact receipt_artifact) (= current_lock receipt_lock)))
(define-fun admit () Bool (and bound report_matches authenticated enforced executed))
; Three independent identity changes cannot be accepted by a stale receipt.
(push) (assert (and admit (distinct current_tree receipt_tree))) (check-sat) (pop)
(push) (assert (and admit (distinct current_artifact receipt_artifact))) (check-sat) (pop)
(push) (assert (and admit (distinct current_lock receipt_lock))) (check-sat) (pop)
; Missing real execution, authentication or enforcement cannot be replaced by caller claims.
(push) (assert (and admit caller_claims_ready (or (not executed) (not authenticated) (not enforced)))) (check-sat) (pop)
; A matched self-report and exact identities are insufficient.
(push) (assert (and bound report_matches caller_claims_ready (not authenticated) admit)) (check-sat) (pop)
; Negative controls: weaker identity gate and weaker evidence gate admit stale or unauthenticated cases.
(push) (assert (and (= current_artifact receipt_artifact) (= current_lock receipt_lock) report_matches authenticated enforced executed (distinct current_tree receipt_tree))) (check-sat) (pop)
(push) (assert (and bound report_matches caller_claims_ready (not executed) (not authenticated))) (check-sat) (pop)
; Reachability control: a fully evidenced abstract state can be accepted.
(push) (assert admit) (check-sat) (pop)
