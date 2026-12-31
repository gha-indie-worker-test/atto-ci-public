; A bounded happens-before ordering lemma for two successive uses of one SPSC slot.
; Integer ranks are a linear extension of sequenced-before and synchronizes-with.
; Assume each acquire reads the corresponding release (or a later suitable publication
; by the same thread). This file does NOT derive reads-from or C++/Java weak-memory axioms.
(set-logic QF_LIA)
(declare-const w0 Int) ; producer writes first payload
(declare-const p0 Int) ; producer publishes first tail
(declare-const t0 Int) ; consumer acquires tail
(declare-const r0 Int) ; consumer reads first payload
(declare-const f0 Int) ; consumer releases head
(declare-const h1 Int) ; producer acquires head before slot reuse
(declare-const w1 Int) ; producer writes next payload
(declare-const p1 Int) ; producer publishes second tail
(declare-const t1 Int) ; consumer acquires second tail
(declare-const r1 Int) ; consumer reads second payload
(declare-const pub0 Bool)
(declare-const free0 Bool)
(declare-const pub1 Bool)
(assert (distinct w0 p0 t0 r0 f0 h1 w1 p1 t1 r1))
; Per-thread sequenced-before.
(assert (and (< w0 p0) (< p0 h1) (< h1 w1) (< w1 p1)))
(assert (and (< t0 r0) (< r0 f0) (< f0 t1) (< t1 r1)))
; Only the matching release/acquire edges cross the threads.
(assert (=> pub0 (< p0 t0)))
(assert (=> free0 (< f0 h1)))
(assert (=> pub1 (< p1 t1)))
(push) (assert (and pub0 free0 pub1))
; No linear extension may place an observed read before publication's payload write.
(push) (assert (not (< w0 r0))) (check-sat) (pop)
; No linear extension may place overwrite before previous consumer read.
(push) (assert (not (< r0 w1))) (check-sat) (pop)
; The second publication also orders its own payload read.
(push) (assert (not (< w1 r1))) (check-sat) (pop)
; Nonvacuous execution satisfying all order constraints.
(check-sat)
(pop)
; Mutants omit exactly one synchronization edge. These are order witnesses,
; not executable data-race tests or guaranteed observed relaxed-memory outcomes.
(push) (assert (and (not pub0) free0 pub1))
(assert (< r0 w0)) (check-sat) (pop)
(push) (assert (and pub0 (not free0) pub1))
(assert (< w1 r0)) (check-sat) (pop)
(push) (assert (and pub0 free0 (not pub1)))
(assert (< r1 w1)) (check-sat) (pop)
