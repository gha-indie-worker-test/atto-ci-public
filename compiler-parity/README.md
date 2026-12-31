# Compiler parity

Each row is a separate target. Pending means no result imported here. Harness links to a merged test and carries no pass credit. Excluded covers actor isolation in actor-free Mini. Other profile exclusions need individual review.

| Profile | Tuples | Borrow | Effects | Isolation | Drain | AOT | ABI | Index |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| java/jvm | [Harness](https://github.com/atto-lang/atto-source.java/pull/3888) | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| java/native-image | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| net/native-aot | [Harness](https://github.com/atto-lang/atto-source.net/pull/1233) | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| rs/wasm | [Harness](https://github.com/atto-lang/atto-source.rs/pull/2269) | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| rs/native | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| llvm/native | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| cranelift/native | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| forge/jit | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| forge/aot | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| js/node | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| js/browser | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| wasm/node | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| wasm/browser | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| wasmtime/host | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| rust/native | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| mini/native | Pending | Pending | Pending | Excluded | Pending | Pending | Pending | Pending |
| atto/bootstrap | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| realtime/bounded | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| hdl/simulation | Pending | Pending | Pending | Pending | Pending | Pending | Pending | Pending |

## First acceptance tests

- **Tuples** — Run 13 values, 8 rejections and 2 overflows against the pinned tuple corpus.
- **Borrow** — Exercise move, rollback and release on early exit (#2004).
- **Effects** — Reject suspension with a live exclusive loan and accept the released control.
- **Isolation** — Exercise copy and isolation boundaries under #2305.
- **Drain** — Cancel outstanding I/O and require exactly one final release.
- **AOT** — Run a sealed artifact without compiler or JIT fallback.
- **ABI** — Swap a compatible provider, reject a bad version and recover.
- **Index** — Compare typed symbols and source spans with another producer.

See [resource cleanup](https://github.com/atto-lang/atto-platform-conformance/issues/2004) and [actor contracts](https://github.com/atto-lang/atto-platform-conformance/pull/2305). Require compiler commit, profile, fixture and artifact digests, executed steps and case outcomes before promotion. Record expected rejections separately from infrastructure errors.

## Reproduce

Run from this directory with Node 20 or newer. The fixture check reads local files only. Supply the Java, .NET and rs copies in that order. Each must match Git blob d9c3aa4bdb6df10b0a97d384fc5a0d9e7ab09aec.

~~~sh
node matrix.mjs > README.md
node matrix.mjs check
node matrix.mjs audit "$JAVA_JSON" "$NET_JSON" "$RS_JSON"
node matrix.mjs plan
~~~

Use node matrix.mjs gaps for a read-only comparison with [compiler parity](https://github.com/orgs/atto-lang/projects/28/views/2). Review gaps before running node matrix.mjs publish with an authorized gh session. Run one publisher at a time. It only adds missing feature/profile drafts to project 28. A failed status assignment leaves an unclassified draft for manual review. Existing cards are never modified.
