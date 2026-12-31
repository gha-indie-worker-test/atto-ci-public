; Pointwise induction over arbitrary integer sequence k, not a bounded event count.
; E = durable effect at k; D = durable dedup marker at k; w = contiguous watermark.
; Atomic transitions and authenticated immutable sequence identity are assumptions.
(set-logic QF_LIA)
(declare-const k Int)
(declare-const j Int)
(declare-const w Int)
(declare-const wn Int)
(declare-const E Bool)
(declare-const D Bool)
(declare-const En Bool)
(declare-const Dn Bool)
(declare-const nextMarker Bool)
(define-fun inv ((wm Int) (e Bool) (d Bool)) Bool
  (and (>= wm 0) (= e (or d (<= k wm))) (=> d (> k wm))))
(assert (> k 0))
(assert (> j 0))
; Base case: no effects or markers, watermark zero.
(push)
(assert (not (inv 0 false false)))
(check-sat) ; unsat
(pop)
; Deliver new event only when neither covered nor marked. Replay is a no-op.
(push)
(assert (inv w E D))
(assert (= wn w))
(assert (= En (or E (and (= k j) (> j w) (not D)))))
(assert (= Dn (or D (and (= k j) (> j w) (not D)))))
(assert (not (inv wn En Dn)))
(check-sat) ; unsat
(pop)
; Advance exactly one slot, only if next slot has a durable marker.
; When k is that slot, nextMarker must equal its marker D.
(push)
(assert (inv w E D))
(assert nextMarker)
(assert (=> (= k (+ w 1)) (= nextMarker D)))
(assert (= wn (+ w 1)))
(assert (= En E))
(assert (= Dn (and D (> k wn))))
(assert (not (inv wn En Dn)))
(check-sat) ; unsat
(pop)
; Under invariant, accepted new effect cannot already have been applied.
(push)
(assert (inv w E D))
(assert (= j k))
(assert (> j w))
(assert (not D))
(assert E)
(check-sat) ; unsat
(pop)
; A crash/reopen preserving durable state preserves the invariant.
(push)
(assert (inv w E D))
(assert (= wn w))
(assert (= En E))
(assert (= Dn D))
(assert (not (inv wn En Dn)))
(check-sat) ; unsat
(pop)
; Mutant: drop a marker above watermark.
(push)
(assert (inv w E D))
(assert D)
(assert (= wn w))
(assert (= En E))
(assert (not Dn))
(assert (not (inv wn En Dn)))
(check-sat) ; sat
(pop)
; Mutant: advance over a missing next event.
(push)
(assert (inv w E D))
(assert (= k (+ w 1)))
(assert (not D))
(assert (= wn (+ w 1)))
(assert (= En E))
(assert (not Dn))
(assert (not (inv wn En Dn)))
(check-sat) ; sat
(pop)
; Mutant: restart resets watermark after prefix marker compaction.
(push)
(assert (inv w E D))
(assert (<= k w))
(assert (= wn 0))
(assert (= En E))
(assert (= Dn D))
(assert (not (inv wn En Dn)))
(check-sat) ; sat
(pop)
; Mutant: ignore watermark when deciding whether to apply.
(push)
(assert (inv w E D))
(assert (= k j))
(assert (not D))
(assert E)
(check-sat) ; sat
(pop)
