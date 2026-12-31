; Scoped atomic publication/reuse model, not a full C11 consistency checker.
; Two payload locations with fixed modification order init < gen1 < gen2.
; Reader observes a publication of gen1 and acknowledges completion.
; Boolean edges encode synchronizes-with only when the acquire reads the
; matching release. Transitive happens-before follows program order.
(set-logic QF_LIA)
(declare-const seen-x Int)
(declare-const seen-y Int)
(declare-const publish-release Bool)
(declare-const publish-acquire Bool)
(declare-const reads-publication Bool)
(declare-const ack-release Bool)
(declare-const ack-acquire Bool)
(declare-const reads-ack Bool)
(define-fun publication-hb () Bool (and publish-release publish-acquire reads-publication))
(define-fun reuse-hb () Bool (and ack-release ack-acquire reads-ack))
(define-fun torn () Bool (distinct seen-x seen-y))
(assert (and (<= 0 seen-x) (<= seen-x 2) (<= 0 seen-y) (<= seen-y 2)))
; Per-location atomic coherence axioms, assuming the specified HB edges:
; write/read coherence forbids reading earlier than an HB-before write;
; read/write coherence forbids reading a write that is HB-after the read.
(assert (=> publication-hb (and (>= seen-x 1) (>= seen-y 1))))
(assert (=> reuse-hb (and (< seen-x 2) (< seen-y 2))))
(echo "publication_excludes_old")
(push)(assert publication-hb)(assert (or (= seen-x 0) (= seen-y 0)))(check-sat)(pop)
(echo "ack_excludes_next_generation")
(push)(assert reuse-hb)(assert (or (= seen-x 2) (= seen-y 2)))(check-sat)(pop)
(echo "complete_handoff_exact_snapshot")
(push)(assert publication-hb)(assert reuse-hb)(assert (or (distinct seen-x 1) (distinct seen-y 1)))(check-sat)(pop)
(echo "complete_handoff_no_tear")
(push)(assert publication-hb)(assert reuse-hb)(assert torn)(check-sat)(pop)
(echo "witness_complete_atomic_handoff")
(push)(assert publication-hb)(assert reuse-hb)(assert (= seen-x 1))(assert (= seen-y 1))(check-sat)(pop)
(echo "mutant_relaxed_publication")
(push)(assert (not publish-release))(assert publish-acquire)(assert reads-publication)(assert reuse-hb)(assert (= seen-x 0))(assert (= seen-y 1))(check-sat)(pop)
(echo "mutant_relaxed_reader")
(push)(assert publish-release)(assert (not publish-acquire))(assert reads-publication)(assert reuse-hb)(assert (= seen-x 1))(assert (= seen-y 0))(check-sat)(pop)
(echo "mutant_wrong_publication_reads_from")
(push)(assert publish-release)(assert publish-acquire)(assert (not reads-publication))(assert reuse-hb)(assert (= seen-x 0))(assert (= seen-y 1))(check-sat)(pop)
(echo "mutant_reuse_without_ack_acquire")
(push)(assert publication-hb)(assert ack-release)(assert (not ack-acquire))(assert reads-ack)(assert (= seen-x 2))(assert (= seen-y 1))(check-sat)(pop)
(echo "mutant_reuse_wrong_ack_reads_from")
(push)(assert publication-hb)(assert ack-release)(assert ack-acquire)(assert (not reads-ack))(assert (= seen-x 1))(assert (= seen-y 2))(check-sat)(pop)
