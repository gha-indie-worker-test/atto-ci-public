# Aggregate ADT mailbox accounting induction

This abstract model uses arbitrary nonnegative pending and committed record counts and byte charges, symbolic capacity, cumulative admission and release counters, and a fixed close policy (drain committed or abort all). Selected record membership and a valid remainder are assumptions. It is not a proof of ticket-map membership, FIFO, per-message exactly-once destruction, allocator failure, authenticated actors, concurrent linearization, guest code or production refinement.

Invariant: cumulative admitted counts and bytes equal pending plus committed plus cumulatively released. The invariant, exact refunds and both close policies hold for arbitrary finite serialized modeled traces, independent of a chosen record-count bound. Java logical proxy dispatch/physical completion is not modeled separately: treat a committed record as retained until its terminal completion, not dispatch.

Exact blob 586e26d93700be02eff982bc38f7bb8042d1eacc executed using local libz3: ten UNSAT counterexample queries, four SAT weakened-guard witnesses and four SAT non-vacuity controls.

Run `z3 formal/adt-aggregate-mailbox-v1.smt2`.
