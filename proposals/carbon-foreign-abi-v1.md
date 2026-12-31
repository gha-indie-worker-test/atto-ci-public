# Versioned native ABI and foreign resource contracts

Draft / NOT_EXECUTED.

Stable versioned C boundary, evolving internal ABI; C++ adapters via generated C shims first, explicit layout, calling convention, allocator, retained loans, callback cardinality, exception translation and async completion fences. Reconcile atto-source.java#924 and legacy #1350; no unsafe foreign code assumed verified.

## Qualification
Preserve canonical Atto grammar, full AOT, zero guest GC, actor isolation, stackless continuations and deterministic reclamation. No new keywords ratified. Require positive and negative compiled guest fixtures, exact-head evidence, clean/incremental differential tests where applicable and fail-closed unsupported targets. Initial overlap search performed; full semantic disposition pending.
