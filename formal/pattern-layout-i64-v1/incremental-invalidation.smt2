; Local obligations for a finite reverse-dependency closure certificate.
; Edge direction: dependency -> dependent. Graph and seed inventory are assumed exact.
; Closure plus seed inclusion gives completeness by induction on path length.
; Each marked non-seed must have a marked predecessor of strictly lower natural rank.
; Soundness then follows by induction on rank; no disconnected cycle can justify itself.
; These are local model obligations, not a verified implementation or cache key proof.
(set-logic QF_LIA)
(declare-const dependencyDirty Bool)
(declare-const dependentDirty Bool)
(declare-const oldEdge Bool)
(declare-const newEdge Bool)
(declare-const seed Bool)
(define-fun edge () Bool (or oldEdge newEdge))
(define-fun closed () Bool (=> (and edge dependencyDirty) dependentDirty))
(echo "old_edge_propagation")
(push)(assert closed)(assert oldEdge)(assert dependencyDirty)(assert (not dependentDirty))(check-sat)(pop)
(echo "new_edge_propagation")
(push)(assert closed)(assert newEdge)(assert dependencyDirty)(assert (not dependentDirty))(check-sat)(pop)
(echo "seed_inclusion")
(push)(assert (=> seed dependentDirty))(assert seed)(assert (not dependentDirty))(check-sat)(pop)
; A local witness for a marked node. Rank is a natural number.
(declare-const rank Int)
(declare-const parentRank Int)
(define-fun support () Bool (or seed (and edge dependencyDirty (<= 0 parentRank) (< parentRank rank))))
(echo "rank_zero_requires_seed")
(push)(assert support)(assert (= rank 0))(assert (not seed))(check-sat)(pop)
(echo "nonseed_has_real_marked_predecessor")
(push)(assert support)(assert (not seed))(assert (or (not edge) (not dependencyDirty)))(check-sat)(pop)
(echo "nonseed_rank_strictly_decreases")
(push)(assert support)(assert (not seed))(assert (or (< parentRank 0) (>= parentRank rank)))(check-sat)(pop)
; Two-node cycle cannot supply two decreasing witnesses simultaneously.
(echo "two_node_cycle_not_self_supporting")
(push)(assert (< parentRank rank))(assert (< rank parentRank))(check-sat)(pop)
; Complementary mutation controls show why each rule is required.
(echo "mutant_ignore_removed_edge")
(push)(assert (=> (and newEdge dependencyDirty) dependentDirty))(assert oldEdge)(assert (not newEdge))(assert dependencyDirty)(assert (not dependentDirty))(check-sat)(pop)
(echo "mutant_ignore_added_edge")
(push)(assert (=> (and oldEdge dependencyDirty) dependentDirty))(assert newEdge)(assert (not oldEdge))(assert dependencyDirty)(assert (not dependentDirty))(check-sat)(pop)
(echo "mutant_omit_seed")
(push)(assert seed)(assert (not dependentDirty))(check-sat)(pop)
(echo "mutant_equal_rank_cycle")
(push)(assert (not seed))(assert dependencyDirty)(assert dependentDirty)(assert edge)(assert (= rank parentRank))(assert (>= rank 0))(check-sat)(pop)
(exit)
