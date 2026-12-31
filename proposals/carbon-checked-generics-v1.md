# Definition-checked generic contracts and coherence

Draft / NOT_EXECUTED.

Check generic bodies under explicit type/value/interface bounds before instantiation. Associated types/constants, conditional implementations, coherence, explicit ownership/effects/cardinality/capability obligations; reject unused invalid generic definitions. Shared and specialized AOT must be semantically equivalent. Reconcile #971, atto-source.rs#604, legacy attolang-language-spec.md#78.

## Qualification
Preserve canonical Atto grammar, full AOT, zero guest GC, actor isolation, stackless continuations and deterministic reclamation. No new keywords ratified. Require positive and negative compiled guest fixtures, exact-head evidence, clean/incremental differential tests where applicable and fail-closed unsupported targets. Initial overlap search performed; full semantic disposition pending.
