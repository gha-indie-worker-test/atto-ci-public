# Ownership cleanup attempt accounting

This extends the immutable eight-slot snapshot proof in ../owned-cleanup-prefix.
Compact the locally owned registration indices in increasing order, excluding moved
and unregistered slots. Let n be the resulting length (any finite nonnegative
integer), p the unclaimed prefix length, a the single in-flight attempt indicator,
and s/f the completed successful/failed attempt counts.

Invariant: p + a + s + f = n, all counts nonnegative, a in {0,1}.
Claim index p-1 only when a=0 and p>0; decrement p and set a=1.
Completion retires the in-flight attempt, increments exactly one outcome count,
and clears a. Cancellation latches a flag without changing this cleanup state.
The rank 2p+a decreases by one on each claim or completion. Given eventual
completion and scheduling of enabled cleanup steps, exactly 2n productive
transitions reach p=a=0. Monotonically decreasing claim indices give reverse
registration order without retrying a claimed slot. This is attempt accounting,
not evidence of successful physical resource release.

The solver checks nine UNSAT obligations and three SAT defective-transition
witnesses. The independent finite trace reference enumerates 41,870 cases and
270,640 productive transitions, including moved slots, mixed outcomes and one
cancellation request at every boundary (or none). The algebraic cancellation
check covers idempotence; it does not model a concurrent scheduler.

Proposed policy for this model only: continue older cleanup attempts after a
failed attempt, do not retry automatically, and latch cancellation. The language
specification still needs to establish failure aggregation, precedence relative
to an original exception, and how unreleased resources are contained. The model
excludes physical effects, crashes, indefinitely suspended destructors, dynamic
ownership changes, concurrent claim races, and backend refinement. It does not
certify exactly-once physical execution or production actor cancellation.
