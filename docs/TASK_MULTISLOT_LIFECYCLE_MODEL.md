# Multi-slot logical task lifecycle model

Extends the single-slot reference in #1080. Two independent slots, two nonzero
generations and two suspension sequence numbers per incarnation. Issued wake
tokens remain replayable forever within the finite exploration; delivery can
select any slot. Correct admission checks slot, generation and sequence,
requires WAITING, and advances to READY atomically. Completion and cancellation
are competing atomic settlement actions; an executing carrier retains its pin
after settlement until explicit release. Reclamation requires one implicit
cleanup (this slice has one registration per incarnation) and quiescence.

TLC safety invariants: typed state, wake fence, one settlement, at most one
cleanup, quiescent retirement and pin discipline. Mutation configurations
remove cross-slot, generation or sequence fencing, allow double settlement,
duplicate cleanup, or pinned retirement; each must produce the corresponding
invariant counterexample. Terminal deadlocks are allowed; no fairness/liveness
claim. This is logical atomic state exploration, not actual compiler lowering,
hardware atomics, arbitrary memory corruption, physical allocation or actor
isolation. Generation/ticket exhaustion is bounded rather than wrapping.
