# Scalar wrapper-call elision reference — candidate contract

This is a bounded abstract model, not production compiler execution or a backend capability claim. Related: [tail calls](../docs/tail-calls-v1.md) and [borrow register forwarding](OrderedBorrowRegisterForwarding.md).

## First supported candidate shape

A statically resolved, nonrecursive wrapper returns exactly a single direct call to a fixed callee. Its formals and result are plain scalar values. Its forwarding expressions are only reads of evaluated scalar formal slots; constants, conversions, references, defaults, dynamic dispatch, and effectful wrapper bodies are outside this first slice. Evaluate all original actual expressions exactly once, in source order; bind formal identities, then project the already-evaluated values in callee argument order. A repeated projection is a repeated value read, not a repeated argument evaluation. Omitted projections do not omit evaluation. Preserve target identity, checked arithmetic, result/error propagation and observable trace. Reject when any fact needed for eligibility is missing, or when there is pending cleanup, a handler, live ownership, suspension, actor authority, cancellation, observable frame identity, incompatible ABI, recursion, or unresolved target. The abstract admission flags are premises, not facts established from IR.

## Executed model

Three arguments, all six source-to-formal permutations, three representative scalar values, eight trap masks, nine two-argument projections, and three target behaviors produce 34,992 histories. The oracle uses a separate formal-binding frame; the rewrite uses materialized source-order slots and an inverse mapping. Exact outcomes and ordered events must agree. The barrier table exhausts 1,024 Boolean configurations. Each of six intentionally weakened rewrites has observed counterexamples. The finite model is not a universal theorem for arbitrary values, runtime traces, effects, ownership or compiler IR.

## Backend evidence requirement

For Java/Graal, Rust, LLVM, Cranelift, Forge, .NET, JS, Wasm and Wasmtime: inspect the real optimizer candidate, qualify the static target and eligibility facts, compile the same source corpus with optimization off/on, compare emitted calls and actual guest outcomes including traps and evaluation traces, retain negative controls, and record exact tree and compiler binary identities. Do not advertise production parity from reference-only CI. No changes to any compiler backend are made here.

Run: `node formal/ScalarWrapperCallElision.mjs`.
