# Replay multi-byte boundary reference

Complement, not replacement, of `formal/replay-ack-state-refinement.mjs` and `formal/ReplayAckOrder.smt2`. Public source correspondence: [Java #2387](https://github.com/atto-lang/atto-source.java/pull/2387), exact commit bf8a46491cab4037fb7f2dd0b60f9049787f781a, reviewed `stdlib/replay_stream.atto` blob `d223d1ac27c0684214173a8d87429f5aae5484ec`. Model Git blob `1eec524146ec4c93f443c9d39a6aa95bbd0f07b7` is identical to that PR.

## Evidence

Local execution of the same model function in V8: ATTO_REPLAY_MULTIBYTE_ORACLE_PASS states=252 transitions=12920 mutants=9. 16 observed outcome classes. Capacities 1–3, depth at most four, specified small payload and operation alphabet, initial empty and drained near-INT32_MAX abstract states. Compare concrete ring-index semantics with a retained-log oracle. Nine mutants detect partial invalid writes, missing exhaustion, incorrect ring wrap, implicit ACK, stale generation acceptance in send/ACK/read, expired reads and invalid read-size admission. Near-limit state is a seeded abstract state, not a production fixture that has processed billions of bytes.

## Required backend refinement

For each Java/Graal, LLVM, .NET, Wasm, Forge, Rust, JS and Cranelift compiler that implements the contract:

1. Compile the actual shared guest using its strict source-entry path. Pin both compiler and guest source identities and capture actual execution, never mere parser acceptance.
2. Exercise multi-byte invalid-data rejection with a valid preceding byte and verify all checkpoint fields and retained bytes unchanged. Exercise stale generation, ordered sent and ACK bounds, expired/future reads, empty successful reads, partial reads and full-ring wrap.
3. Exercise checked signed offset exhaustion via an independently reviewed test seam or source-derived arithmetic proof. Do not expose production mutation of private replay state merely for testing. Never silently narrow signed offsets or substitute a scaled-limit guest for the true arithmetic bound.
4. Require rejection of moved-value reuse independently from the pure reference model; it does not model affine identities. Require precise diagnostic/negative-control evidence.
5. Record actual guest invocation, source and binary hashes, material runner steps, and per-target outcome. Keep host reference, JVM, interpreted guest in Native Image, and true native guest AOT receipts distinct.

All actual backend refinement statuses remain **unverified by this PR**. The model is bounded sequential, not a general induction, concurrency proof, allocation proof, transport authorization or compiler ownership proof. The common-source location and backend-specific admission must be independently resolved; a missing same-path file is not proof a feature is absent.
