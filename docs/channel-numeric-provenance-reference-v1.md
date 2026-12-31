# Channel numeric width provenance — reference v1

This is a backend-neutral candidate conformance contract, derived from the real Java strict select regression in atto-lang/atto-source.java#2274. The exact reference model is shared with Java #2279 (Git blob `f47eac103979678e168b03cc1d64eee8f1c2fe20`). It models one channel, one alias and a single buffer slot over six distinct numeric source identities, plus unknown evidence. It is not a refinement proof of a compiler, concurrent runtime, or transport.

## Obligations for each strict backend

| Case | Required behavior |
| --- | --- |
| Same-width constructor, handle transfer, write and inferred select read | Accept; preserve exact numeric identity |
| Same-width explicit select binding annotation | Accept |
| Constructor type argument vs declared channel type differs | Reject unless an explicit checked conversion establishes a different channel |
| Alias initialization or reassignment changes a width within the same erased family | Reject |
| Argument or returned handle retyping changes a width | Reject |
| Typed write changes payload width | Reject without explicit checked conversion |
| Typed select annotation changes payload width | Reject |
| Opaque handle with lost source witness is annotated or retyped as exact | Reject or retain unknown; never manufacture exact evidence |
| Ordinary nonnumeric payloads | Existing capability and ownership checks remain independent |

Witness transfer includes constructors, aliases, assignment, parameters and returns; validating only the read annotation is insufficient. A width-preservation implementation must handle each route or fail closed at unsupported routes. The counterexamples in the executable model are conceptual traces, not runnable guest programs. The reference does not specify scalar conversion syntax, channel scheduling, native representation, detached selects or Future/await. Exact language-level source cases should follow the canonical specification, with positive and negative compiler execution on each backend.

Run `node tests/channel-numeric-provenance-reference-v1.mjs`. Expect 36 states, 186 edges, zero violations, six nonvacuity controls and five mutation counterexamples. The host-only model may execute under any suitable JavaScript engine. The workflow binds the model blob and checkout SHA. No compiler or guest result is inferred.

## Backend evidence

Java, LLVM, Forge, .NET, Wasm, Cranelift, Rust, JS and other supported backends: **NOT_EXECUTED** for this shared contract. Require independently recorded current exact-source guest compilation/execution and negative diagnostics before claiming parity. Existing Java #2274 candidate tests do not establish all transfer invariants.
