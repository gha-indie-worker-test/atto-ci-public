# Proof-to-implementation evidence receipt v1

**Status: structural contract candidate.** A valid object is not a proof certificate, not authenticated execution evidence, and not a claim that a backend implementation refines a model. The validator deliberately returns `authenticated:false`, `proofSoundnessCertified:false`, `implementationRefinementCertified:false` and `releaseTrusted:false`.

## Evidence chain

A future trusted verifier must connect four distinct artifacts:

1. **Model:** exact solver input blob, solver/version, expected and observed ordered SAT/UNSAT verdict vectors, aggregate counts, transcript digest and authenticated solver run/job.
2. **Implementation:** exact backend repository, commit/tree, a canonical per-file blob manifest, compiler binary/toolchain identity and implementation test manifest.
3. **Refinement crosswalk:** a reviewed mapping from each model invariant to a specific implementation assertion and source region. Merely listing similar names is not a refinement proof.
4. **Mutation controls:** a controlled mutation of the implementation that violates a mapped invariant and is killed by the relevant test. Each control binds the original and mutated target-blob SHA-256 values, which must differ, plus a distinct mutated source commit and a successful run against that exact mutant head.

## Claims and limits

- `MODEL_ONLY`: solver/model evidence only. No compiler artifact digest, implementation run, test execution or mutation may be claimed; implementation source identity may be pinned for future work.
- `MODEL_PLUS_IMPLEMENTATION_TESTS`: model plus exact-head implementation tests. This is not a proof of refinement.
- `MUTATION_SENSITIVE`: model, implementation tests and at least one killed mutation control. This demonstrates test sensitivity, not complete correctness.

The schema requires complete SAT/UNSAT accounting, successful nonzero-step solver and implementation jobs, complete test accounting and exact source identities. A trusted verifier must additionally authenticate GitHub runs/jobs, recompute all source and artifact hashes, check solver binary identity, independently replay and compare the full ordered SAT/UNSAT verdict vector, verify mutation patch bytes, prove the target blob changed, and establish that each mutation actually violates the mapped invariant. Mutation test jobs must run against a distinct, pinned mutated source commit; a result from the original unmutated commit is not accepted as a mutation kill.

## Example focus: owner-issued physical access permit

The current owner-permit SMT draft [#1550](https://github.com/atto-lang/atto-platform-conformance/pull/1550) models logical length, physical capacity, operation epoch and stale receipt rejection. The LLVM implementation candidate is [#1870](https://github.com/atto-lang/atto-source.llvm/pull/1870). This receipt defines the missing evidence shape for linking the model to the exact implementation and mutation tests.

The existing SMT model's UNSAT/SAT counts are model-level facts only. The C++ pointer lifetime, concurrency behavior and emitted LLVM code still need separate implementation refinement arguments and executable evidence.

## Related shared contracts

- [Compiler build provenance #1552](https://github.com/atto-lang/atto-platform-conformance/pull/1552): source/mirror/build/artifact identity.
- [Optimization evidence #1553](https://github.com/atto-lang/atto-platform-conformance/pull/1553): comparable six-backend measurements.
- [Owner-permit SMT #1550](https://github.com/atto-lang/atto-platform-conformance/pull/1550): model-level bounds and stale-permit controls.
- [Typed physical layout adapter #1870](https://github.com/atto-lang/atto-source.llvm/pull/1870): implementation candidate.

## Tests

Run `node --test tests/proof-implementation-receipt-v1.test.mjs`. These tests cover structural rejection of mismatched verdicts, wrong heads, zero-step jobs, incomplete test counts, bad manifests, unmapped obligations and surviving mutations. They do not authenticate runs or prove refinement.

## Nine-backend identity binding

The structural validator accepts `java`, `rs`, `llvm`, `net`, `cranelift`, `wasm`, `js`, `forge`, `wasmtime` only when the source repository is the corresponding `atto-lang/atto-source.<backend>` and the compiler commit equals the source commit. Mutation controls must change the source tree, identify a path present in both manifests, and name a mapped proof obligation. These are consistency constraints, not authentication or evidence of compiled guest execution.
