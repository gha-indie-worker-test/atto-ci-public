# P0: Branchable data and computational state

Define branch lineage DAG, immutable snapshot identity, fork isolation, typed diffs, three-way merge with explicit base, conflict rejection/application policies, invariant validation and atomic publication. Branch actor state, persistent collections, database adapters, materialized views, dependency graphs and compatible solver state. Reuse immutable nodes only with verified provenance; isolate mutable operators. No duplication of live sockets, capabilities or irreversible effects; explicit restoration policies. Branch identity, epochs, schema/code compatibility, retention, quota and deterministic reclamation. Propose std.branch, std.snapshot, std.diff, std.merge, std.cas, std.versioned integrated with std.delta and std.incremental; reconcile existing APIs. Database adapters must declare snapshot/branch capabilities; no claim all DBs support cheap forks. TenantVM branching conditional on isolation and capability restoration.

Companion to DBSP incremental functions v1 and atto-spec #1063 / atto-platform-conformance #2385. Preserve full AOT, zero tracing GC, actor isolation, single/multithread parity and bounded deterministic reclamation. Design only; implementation and qualification outstanding.

AI attribution: OpenAI GPT-6.2 Sol Instant.
