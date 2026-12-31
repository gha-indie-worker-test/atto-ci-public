; Two arbitrary distinct slots under a common serialized parent.
; Abstract model, not a refinement of SQLite or the Rust implementation.
(set-logic QF_BV)
(declare-const selected Bool)
(declare-const exists0 Bool)
(declare-const exists1 Bool)
(declare-const revision0 (_ BitVec 63))
(declare-const revision1 (_ BitVec 63))
(declare-const expected (_ BitVec 63))
(declare-const count (_ BitVec 7))
(declare-const valid Bool)
(declare-const current_parent Bool)
(declare-const commit Bool)
(define-fun maxrev () (_ BitVec 63) (_ bv9223372036854775807 63))
(assert (bvule count (_ bv64 7)))
(assert (bvuge count (bvadd (ite exists0 (_ bv1 7) (_ bv0 7)) (ite exists1 (_ bv1 7) (_ bv0 7)))))
(assert (= exists0 (not (= revision0 (_ bv0 63)))))
(assert (= exists1 (not (= revision1 (_ bv0 63)))))
(define-fun present () Bool (ite selected exists1 exists0))
(define-fun prior () (_ BitVec 63) (ite selected revision1 revision0))
(define-fun admit () Bool (and valid current_parent commit (= prior expected) (bvult prior maxrev) (or present (bvult count (_ bv64 7)))))
(define-fun next0 () (_ BitVec 63) (ite (and admit (not selected)) (bvadd revision0 (_ bv1 63)) revision0))
(define-fun next1 () (_ BitVec 63) (ite (and admit selected) (bvadd revision1 (_ bv1 63)) revision1))
(define-fun next_count () (_ BitVec 7) (ite (and admit (not present)) (bvadd count (_ bv1 7)) count))
; Rejection stutters; independent slot revision remains unchanged.
(push)(assert (and (not admit) (or (not (= next0 revision0)) (not (= next1 revision1)) (not (= next_count count)))))(check-sat)(pop)
(push)(assert (and admit selected (not (= next0 revision0))))(check-sat)(pop)
(push)(assert (and admit (not selected) (not (= next1 revision1))))(check-sat)(pop)
; Quota and nonwrapping revision.
(push)(assert (bvugt next_count (_ bv64 7)))(check-sat)(pop)
(push)(assert (and admit (not present) (= count (_ bv64 7))))(check-sat)(pop)
(push)(assert (and admit (= prior maxrev)))(check-sat)(pop)
; A second same-slot writer with the original expected revision cannot win.
(define-fun newprior () (_ BitVec 63) (ite selected next1 next0))
(push)(assert (and admit (= newprior expected)))(check-sat)(pop)
; Foreign or stale parent cannot publish.
(push)(assert (and admit (not current_parent)))(check-sat)(pop)
; Distinct-slot writer uses its own original revision and remaining capacity.
(define-fun other_present () Bool (ite selected exists0 exists1))
(define-fun other_prior () (_ BitVec 63) (ite selected revision0 revision1))
(define-fun other_next () (_ BitVec 63) (ite selected next0 next1))
(define-fun other_admit () Bool (and valid current_parent commit (= other_prior other_next) (bvult other_prior maxrev) (or other_present (bvult next_count (_ bv64 7)))))
(push)(assert (and admit (not present) (not other_present) (bvule count (_ bv62 7)) (not other_admit)))(check-sat)(pop)
(push)(assert (and admit (not present) (not other_present) (= count (_ bv63 7)) other_admit))(check-sat)(pop)
(push)(assert (and admit other_present (bvult other_prior maxrev) (not other_admit)))(check-sat)(pop)
; Controls: distinct existing slot can update at capacity; fresh insertion
; at capacity would pass without quota; distinct slots may independently start
; at revision 0; omitted slot identity could confuse their revisions.
(push)(assert (and admit present (= count (_ bv64 7))))(check-sat)(pop)
(push)(assert (and valid current_parent commit (not present) (= count (_ bv64 7)) (= prior expected) (bvult prior maxrev)))(check-sat)(pop)
(push)(assert (and admit (not exists0) (not exists1) (= count (_ bv0 7))))(check-sat)(pop)
(push)(assert (and exists0 exists1 (= revision0 revision1)))(check-sat)(pop)
