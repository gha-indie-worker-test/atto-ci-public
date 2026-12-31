; A local obligation over arbitrary nonnegative integer ranks on a fixed node set.
; Each edge is admitted iff its source rank strictly exceeds its destination.
; Graph-wide reuse requires checking all added edges and unchanged node identity.
(set-logic QF_LIA)
(declare-const src Int)
(declare-const dst Int)
(declare-const oldEdge Bool)
(declare-const newEdge Bool)
(assert (and (>= src 0) (>= dst 0)))
(define-fun decreases () Bool (> src dst))
(define-fun oldValid () Bool (=> oldEdge decreases))
(define-fun newValid () Bool (=> newEdge decreases))
; Deletion-only edit cannot invalidate a valid old rank assignment.
(push)
(assert (and oldValid (=> newEdge oldEdge) (not newValid)))
(check-sat)
(pop)
; Valid old certificate plus validated added edges preserves validity.
(push)
(assert (and oldValid (=> (and newEdge (not oldEdge)) decreases) (not newValid)))
(check-sat)
(pop)
; Rechecking only the unchanged edges is insufficient.
(push)
(assert (and oldValid (not oldEdge) newEdge (not newValid)))
(check-sat)
(pop)
; An insertion with a decreasing edge is possible.
(push)
(assert (and (not oldEdge) newEdge decreases newValid))
(check-sat)
(pop)
; Added nondecreasing edge cannot be accepted by a sound local checker.
(push)
(assert (and newEdge (<= src dst) newValid))
(check-sat)
(pop)
