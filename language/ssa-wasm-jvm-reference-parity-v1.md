# Bounded scalar leaf reference parity: Wasm and JVM

Status: draft, standalone reference qualification. This is a current-main additive companion to the earlier scalar leaf drafts, not a replacement for the SSA specification or a claim of production compiler parity.

The supported test profile has no arguments, calls, loops or floating point. At most 128 blocks and 128 values, unique unsigned 32-bit logical IDs, typed Bool/i64 values, strictly forward successors, a complete selected-predecessor phi list, and a typed return. Each ordinary use must be initialized along every incoming path. Intersect predecessor availability, then add the phi definitions after separately checking each incoming source against its predecessor. Phi destinations are distinct from their incoming sources in this restricted forward-only graph.

Reference engines: atto-runtime.wasm #845 (Node 22.16.0, actual binary Wasm) and atto-source.java #3436 (OpenJDK 21.0.12.1, generated Java source compiled by javac, JVM verification enabled). Both execute the same 142 logical fixture families and compare against independent interpretation and formula expectations. Wasm: 2,272 calls, 20,576 aggregate module bytes. JVM: 2,272 calls in each of -Xint and -Xcomp, 4,544 total. Each execution mode detects 116 branch-inversion and 120 omitted-phi discrepancies; equivalent outcomes are not defects detected. Both validators reject eight malformed fixtures. Forced-compilation mode is not a per-method JIT receipt.

Exact source blobs: Wasm eeb0fd18ffda99af3b9fdc348b7ecd4d01428462; JVM db9962acb80a1bda2f8f831ac3acc99b30cbc319. Hosted material tests pending. No actual Atto parser, Java backend, Wasmtime backend or Rust compiler execution is established.

Executed Z3 4.13.3.0 models:
- formal/ssa-definite-init-join-v1.smt2 (10292246b7ec22c36021944698543870427e75ec): 4 UNSAT and 2 SAT controls. Intersection soundness and completeness at two predecessors, phi extension conditional on valid writes, additional predecessor monotonicity; omitted-phi and union-join counterexamples.
- formal/ssa-wasm-forward-dispatch-v1.smt2 (ba2de77555bc602db4a1fcc52878bf2f6c4d6da2): 6 UNSAT and 2 SAT controls. Bounded forward dispatch, correct selected successor, skipped blocks and final scan, self-edge and wrong-branch controls. Both models were replayed locally.

By finite induction the intersection result extends to any finite nonempty predecessor set. Strictly increasing block numbers and valid terminal returns imply termination in the bounded profile. These are mathematical arguments over the models, not a mechanized whole-emitter refinement proof. Next: wire production compiler output to the same corpus, qualify exact-head runs, and extend to actual Wasmtime and other backends.
