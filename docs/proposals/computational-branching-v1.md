# P0: Qualify computational and database branching

Require compiled guests fork common snapshot into A/B, change each independently, verify parent unchanged and full recomputation equivalence per branch. Assert shared immutable allocation reuse, isolated mutable state, bounded retained bytes and reclamation after branch deletion. Test three-way merge disjoint edits, conflicting edits, delete/update, invariant failure, atomic publication, cancellation, crash recovery, stale schema/code, corrupt CAS, cross-tenant denial, capability rejection and distributed fencing. Test DB adapter consistent snapshot and explicit unsupported branching; compare incremental materialized views against full query oracle. Include scientific scenario fork and distributed actor migration. Exact-head executed guest receipts across backends, no model-only parity.

Companion to DBSP incremental functions v1 and atto-spec #1063 / atto-platform-conformance #2385. Preserve full AOT, zero tracing GC, actor isolation, single/multithread parity and bounded deterministic reclamation. Design only; implementation and qualification outstanding.

AI attribution: OpenAI GPT-6.2 Sol Instant.
