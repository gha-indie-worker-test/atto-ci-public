# Actor allocation budget reference v1

This is a backend-neutral finite specification model, not a guest/compiler/runtime conformance result. Source donor: atto-source.java main 4e89ab4163e16be28e155ad8c7ebf070c4296654; model Git blob 25d27297a377d4e022bf37013cf39fcb8a3471b2. The model explores two actor-local heap/mailbox ledgers plus a runtime-owned shared pool with actor cap 3 and runtime cap 4, unit transitions, retirement and rejection. The reachable-state invariant is nonnegative charges, actor and runtime caps, and zero charge on retired actors. Rejected operations preserve the entire state; accepted actor operations preserve the peer and shared pool.

Run `node ci/formal/actor-allocation-budget-model.mjs`. Required reference output:

```json
{"states":181,"transitions":2172,"rejected":1136,"retirements":292,"negativeControls":4}
```

Actual authoring V8 execution of the retrieved donor model produced this output. Hosted source-head execution is pending. The model assumes atomic sequential operations; it does not establish weighted byte arithmetic, races, native allocation, liveness, or implementation refinement.

## Backend obligations

For Java, Rust, LLVM, Forge, .NET, Cranelift, Wasm and JS, report separately: (1) reference execution, (2) production ledger correspondence for quota rejection, independent actor retirement, and stale/double refund, (3) compiled guest behavior, (4) native AOT where supported, and (5) concurrency/linearizability obligations. Do not label a backend PASS from reference execution alone. Attach exact source SHA/tree, toolchain, actual executed tests and negative controls. No fresh backend implementation tests are claimed by this port.

Java current-main already has a runtime correspondence fixture; other backend implementation status is not assessed here. Existing exception-route and completion reference models in this repository remain unchanged.
