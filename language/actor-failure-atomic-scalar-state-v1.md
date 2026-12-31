# Failure-atomic scalar actor state updates — candidate contract v1

Status: proposal, not ratified syntax, implementation, or backend certification.

## Scope

Existing lexical critical-write scopes establish state authority and exclude interleaving under the actor-turn contract. They do not by themselves promise transaction rollback. Preserve existing sequential semantics; do not silently change critical-write into a transaction. A distinct opt-in failure-atomic operation is proposed; surface spelling remains undecided.

Initial profile: a statically bounded list of assignments to fixed-size int/bool actor-local scalar fields, one authenticated actor generation and exclusive authority, no suspension, external effects, allocation, escaping references, arbitrary calls, or nested loans. Unknown effects or destinations fail closed. No durability, cross-actor transaction, recovery after process crash, or externally observable I/O atomicity is promised.

## Evaluation and commit

1. Verify actor identity, generation, field layout, mutability, loan ownership, and statically bounded scratch space.
2. Evaluate assignments in source order into nonescaping staged temporaries. Later reads of an assigned field observe the latest staged value; untouched reads use the original state. Repeated assignments replace the staged value. Use checked arithmetic, preserve source evaluation order and failure classification.
3. On any precommit rejection, overflow, cancellation or lost authority, discard scratch values; no actor field is changed. Fatal panic is not converted to a recoverable error. Verify lease cleanup separately.
4. At a non-suspending commit boundary, revalidate authority as required by the runtime profile. Publish only after every potentially failing calculation and validation succeeds. Prove publication cannot fail halfway and cannot be observed partially. If a backend cannot establish this, reject the profile. Cancellation racing commit needs a defined linearization point; after commit it must not claim rollback.
5. Bound scratch space by distinct touched fields and temporary evaluation depth. Stack allocation is an optimization subject to proof, not an unconditional promise of zero allocation across all targets.

## Conformance requirements

| ID | Case | Required outcome |
| --- | --- | --- |
| FA01 | Two valid checked assignments | Both committed |
| FA02 | First calculation overflows | Original state unchanged |
| FA03 | Second calculation overflows | Original state unchanged, unlike sequential prefix commit |
| FA04 | Second expression reads first staged field | Read-your-writes |
| FA05 | Repeated assignment | Last staged value, ordered evaluation |
| FA06 | Unauthorized actor, stale generation, read lease | Reject before mutation |
| FA07 | Cancellation before commit | No mutation; release applicable lease |
| FA08 | Cancellation after commit | Committed outcome, not fictitious rollback |
| FA09 | Effectful/suspending/escaping callback | Reject before artifact publication |
| FA10 | Two actor instances | Other actor untouched |
| FA11 | Unproven scratch or commit bound | Reject strict profile |
| FA12 | Commit interrupted by process crash | Outside this volatile profile; no durability claim |

Actual compilation and execution of shared source fixtures, negative controls, ABI/cleanup checks, and exact-head receipts required independently for Java, Rust, LLVM, .NET, Cranelift, Wasm, JS, Forge and Wasmtime. AttoIndex should distinguish stage, abort, commit and postcommit edges; attach failure class, cleanup obligations, touched fields, source/IR identity and proof provenance. Unknown is not verified.

## Evidence and overlap

Locally executed the exact SMT-LIB file verification/actor-staged-update-v1.smt2 (Git blob be03777fff356bb8450da1c69b12e90f37391e5b) via libz3.so.4. Four UNSAT queries establish model rejection atomicity, authorization, ordered dependent addition and other-slot isolation. Four SAT queries show premature-commit, stale-read and wrong-slot negative controls plus a nontrivial valid update. The model is two checked i64 additions with a dependency, not proof of compiler refinement, commit implementation, cancellation or multi-field generality. Three prior Rust models independently rerun (29 expected solver outcomes). No compiler-produced guest executed this pass.

Complementary existing work: Rust #1619 lexical sealed-state admission, #47 historical port, #167 single-field preview overflow rollback; Java #1676 lexical alias and checked loans; LLVM #763 native Counter; platform conformance #512 canonical lexical state cases (legacy #709); spec #578 durable event sourcing (separate storage transaction). This proposal adds no competing compiler implementation and does not replace those contracts. Existing ready PRs and pending CI heads remain unchanged. Syntax, shared fixture encoding, cancellation and commit refinement require review before implementation. 

## Executable reference increment

Executed the bounded lifecycle model in the JavaScript tool runtime: 14 reachable states, 98 transitions, zero invariant violations. Explicit defective transitions detected: premature publication (2), stale generation commit (1), rollback after committed outcome (2). One atomic abstract commit event is assumed; no synchronization or actual cancellation implementation is proved.

Executed reduced-width differential model in the same runtime: all 589,824 combinations of signed 4-bit initial A/B/delta, two ordered assignments from six operation shapes, and four cancellation positions (including no cancellation). 66,368 commits, 211,328 overflows, 312,128 cancellations; zero mismatches against a separate immutable-history BigInt oracle. Prefix-publish mutant diverged in 211,232 cases; stale-read mutant in 32,032. This covers repeated writes and staged cross-field dependencies but not general MIR or 64-bit compiled behavior.

The four existing SMT files were separately rerun locally with libz3.so.4 after verifying each exact Git blob. All 37 expected outcomes reproduced (22 UNSAT and 15 SAT). The new workflow executes both new JS models and the spec's staged-update SMT on its exact candidate head. CI execution is pending. No new actual guest parity or production implementation is claimed.

## Bounded scalar plan execution reference

A portable C host-only reference in verification/staged-mir/ validates a complete bounded plan before evaluating it: at most four i64 slots and eight instructions, copy/checked-add-slot/checked-add-immediate, canonical operand fields, destination write mask, explicit authority and cancellation cut. Scratch is four i64 values (32 bytes); plan and input/output arrays are fixed-size. Read-your-writes is preserved. Rejection, lack of authority, overflow or cancellation returns the original snapshot; success returns a proposed snapshot. Static buffers require exclusive caller access. The output is **not** actor-state publication, a capability, a typed production MIR, or a thread-safe commit primitive. It assumes trusted, serialized authorization and does not establish generation fencing, bool lowering, scratch escape checking or actual publication atomicity.

Executed the exact three published source blobs locally: C aa7aa9c48d3b36996e3876ebb97b3b3d3faa1229; Python oracle 7b6930205ba6f0b29c41d930267feb5d31600769; Node runner bb0a1172e60fe5b8749fbb9574f51cb9c6b8d3c8. GCC native shared library with UBSan and Clang standalone wasm32 (SHA-256 acc81734c0c111a8ae1f19bbf44444592601d17a2ef4b290b29272ef4c1d870a), executed using Python and Node v22.16.0 respectively: 18,759 cases each (1,835 proposed commits, 6,027 invalid plans, 1,959 unauthorized, 2,600 overflow, 6,338 cancelled); no mismatch. The deterministic corpus includes signed i64 boundaries and seeded plans; it is not exhaustive over all i64 inputs. Initial Clang shared-library UBSan loading failed due to unresolved sanitizer symbols; the executed native test used GCC's linked UBSan runtime. CI added, not yet executed.

Overlap: Java #1674 (legacy #3017) already has manifest-bound typed scalar MIR slot planning; Java #1659 (legacy #2986) already quarantines physical partial publication, and expressly does not promise rollback. Use the existing typed layout/authority pipeline rather than a duplicate implementation. Quarantine is not failure atomicity and the reference's proposed snapshot does not solve physical publication. A production bridge must bind verified plan, field layout, generation and authority, prove non-failing publication under an exclusive turn, and verify commit/abort/cleanup edges. No compiler repository or index implementation changed.
