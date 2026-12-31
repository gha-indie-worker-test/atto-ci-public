# Draft: Design evidence-gated AI migration tools

Expose read-only migration assessment over exact source snapshots, compiler diagnostics, index facts, supported target profile and conformance receipts. Propose structured candidate changes and equivalence obligations; do not automatically execute untrusted repository text or apply/merge modifications without explicit authorized workflow. A candidate must carry base revision, diff, required tests and known unsupported behavior. Report mismatch/rejection evidence rather than infer correctness from translation. Test stale facts, missing receipt, malformed request, timeout and unsupported feature, with bounded input and provenance. Reuse shared tooling protocol #4 and parity replay; no duplicate index or compiler.

## Dependencies and gates
See [syntax agreement](https://github.com/atto-lang/atto-spec/pull/522), [native analyzer](https://github.com/atto-lang/atto-static-analysis.rs/pull/13), [benchmark protocol](https://github.com/atto-lang/atto-benchmarks/pull/16) and [incremental index](https://github.com/atto-lang/atto-index.rs/pull/132). Reconcile existing work before implementation. No implemented feature or executed-test claim.
