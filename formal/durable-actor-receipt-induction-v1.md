# Durable actor receipt conservation: projected induction v1

Companion to merged #1477/#1481 and #1483. Distinct from general receipt inventory
and cleanup-ticket proofs: this model addresses atomic durable actor request effects.

Let a finite ledger map request IDs to either zero (absent) or a positive integer
payload. The revision is the sum of committed payloads. For an arbitrary selected
ID, let `other` denote the sum of every other receipt. A single atomic transition
changes at most that selected ID, so `other` is framed. The symbolic proof checks
that the conservation relation is preserved for arbitrary nonnegative sums and
positive payloads, with no bound on their integer magnitude. The empty ledger
establishes the base. By induction on the length of a sequence of such atomic
transitions, the abstract finite-ledger sum invariant persists for any finite
number of IDs and transitions, under the stated frame and atomicity assumptions.
This is a mathematical composition argument over the solver's projected obligation,
not a quantified array implementation proof.

The model also checks immutable committed payload, pending/committed exclusion,
stale-generation commit/reply rejection, replay identity, crash preservation and
noncommit stutter. It includes three positive and four intentionally unsafe SAT
controls. Expected ordered transcript: ten UNSAT then seven SAT.

Not proved: implementation refinement, arbitrary external effects, integer overflow,
distributed authority, crash atomicity of a real storage implementation, liveness,
or actual compiled guest behavior. Storage atomicity and single-authority fencing
are assumptions. A finite-machine backend must separately prove overflow policy.
