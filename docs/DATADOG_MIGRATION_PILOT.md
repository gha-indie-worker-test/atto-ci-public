# Draft: Qualify strict Native AOT compiler deployment costs

Measure actual .NET compiler build invocation, frontend checks, CIL generation where relevant, Native AOT compile/link, and guest cold startup separately; pin SDK, RID, trimming and AOT settings. Do not add runtime JIT fallback or silently change strict AOT contract. Track process-tree RSS including external tooling, executable size and deterministic diagnostics. Use 2-core Linux and a separately identified Windows profile, with genuine produced executable receipts and negative unsupported API tests. First implementation: phase adapter and independent exact-source guest execution; blocked AOT toolchain remains NOT_EXECUTED.

## Dependencies and gates
Use [benchmark protocol](https://github.com/atto-lang/atto-benchmarks/pull/16), [migration replay](https://github.com/atto-lang/atto-compilers-parity-testing/pull/89) and [evidence admission](https://github.com/atto-lang/atto-platform-conformance/pull/1264). Compare like-for-like target profiles; record exact SHA and real execution. Coordinate with existing Atto and legacy PRs before implementation. This design is not implementation or tested support.
