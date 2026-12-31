(set-logic QF_BV)
; Abstract publication gate. Single atomic compare-and-swap at commit.
; No filesystem durability, hash collision resistance, or runtime proof.
(declare-const epoch (_ BitVec 64))
(declare-const selected (_ BitVec 256))
(declare-const expected_a (_ BitVec 64))
(declare-const expected_b (_ BitVec 64))
(declare-const candidate_a (_ BitVec 256))
(declare-const candidate_b (_ BitVec 256))
(declare-const valid_a Bool)
(declare-const valid_b Bool)
(define-fun maxepoch () (_ BitVec 64) #xffffffffffffffff)
(define-fun eligible ((current (_ BitVec 64)) (expected (_ BitVec 64)) (valid Bool)) Bool
 (and (= current expected) valid (distinct current maxepoch)))
(define-fun commit_a () Bool (eligible epoch expected_a valid_a))
(define-fun epoch_a () (_ BitVec 64) (ite commit_a (bvadd epoch #x0000000000000001) epoch))
(define-fun selected_a () (_ BitVec 256) (ite commit_a candidate_a selected))
(define-fun commit_b () Bool (eligible epoch_a expected_b valid_b))
(define-fun epoch_b () (_ BitVec 64) (ite commit_b (bvadd epoch_a #x0000000000000001) epoch_a))
(define-fun selected_b () (_ BitVec 256) (ite commit_b candidate_b selected_a))
; Rejection preserves both fields.
(push) (assert (and (not commit_a) (or (distinct epoch_a epoch) (distinct selected_a selected)))) (check-sat) (pop)
; Same observed epoch: at most one writer commits, even for identical candidates.
(push) (assert (= expected_a expected_b)) (assert commit_a) (assert commit_b) (check-sat) (pop)
; Epoch strictly advances on commit and does not wrap.
(push) (assert commit_a) (assert (bvule epoch_a epoch)) (check-sat) (pop)
; No unvalidated generation may become selected via publication.
(push) (assert (and commit_b (not valid_b))) (check-sat) (pop)
; Rejected stale B preserves A's selection and epoch.
(push) (assert (and commit_a (= expected_b epoch) (or (distinct selected_b candidate_a) (distinct epoch_b epoch_a)))) (check-sat) (pop)
; Negative controls: omitted epoch comparison permits stale B; omitted cap wraps.
(push) (assert commit_a) (assert (= expected_b epoch)) (assert valid_b) (assert (distinct epoch_a maxepoch)) (check-sat) (pop)
(push) (assert (= epoch maxepoch)) (assert (= expected_a epoch)) (assert valid_a) (assert (= (bvadd epoch #x0000000000000001) #x0000000000000000)) (check-sat) (pop)
; Reachability: fresh second writer can commit against the newly observed epoch.
(push) (assert commit_a) (assert (= expected_b epoch_a)) (assert commit_b) (check-sat) (pop)
