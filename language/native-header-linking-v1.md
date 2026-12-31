# Native header-based separate compilation v1 (draft)

Parent: https://github.com/atto-lang/atto-spec/issues/716

A client MUST compile against a generated or validated textual interface without access to provider source. Imports resolve through explicit build-owned package identities and target-specific library selections. Importing declarations executes no guest code. Proposed extension: `.atto.h`; proposed driver modes: `--emit-header`, `--emit-shared`, `--link=static|dynamic`. Names remain subject to review.

## ABI admission
A canonical interface records schema version, target triple, data layout, calling convention, runtime ABI version, qualified exported symbols, parameter/result representations, ownership and borrow lifetimes, effects, error convention, and actor protocol identities. Unknown schema or unsupported types fail closed. Canonical serialization is deterministic, length-delimited, sorted by qualified symbol identity, with duplicate identities rejected. A digest is an integrity identifier, not publisher authentication. Build-selected artifacts must be authenticated independently; untrusted metadata alone cannot establish compatibility.

Initial profile: fixed-width scalars, explicitly laid-out aggregates with checked size/alignment/offsets, opaque handles with provider-owned destruction. No implicit cross-library allocator transfer, borrowed reference escape, unwinding across ABI boundaries, or implicit GC requirement. Unsupported generic instantiation, actor migration and resilient layouts reject until specified. Effects and ownership contracts must match exactly in v1; future refinement rules require separate specification. A provider may add exports without changing existing contracts; clients bind required symbols only. Fixed layouts cannot change without ABI version change. Library replacement is supported between process executions, not live unloading.

## Native linking
Emit target-appropriate relocatable PIC objects and shared libraries (ELF, Mach-O, PE/COFF). Resolve explicit dependencies without ambient search-path substitution; pin provider identity and verify actual artifact and interface binding before execution. A platform loader may execute initializers, so untrusted libraries must not be loaded merely to inspect metadata. Validate without executing provider code; reject unsupported targets before publishing output. Static linkage remains supported. No JIT or mandatory GC.

## Qualification
Compile provider and header, remove provider source, compile client, link and execute. Replace provider with compatible implementation without recompiling client; reject missing symbols, wrong target, changed layout, ownership, effects, runtime ABI and tampered artifact. Test LLVM-to-Cranelift and reverse on identical target. Verify deterministic interfaces, no output on admission failure, no allocator mismatch, and no implicit initialization. Model admission as conjunction of all required contract predicates; prove admitted bindings imply each predicate and use weakened-predicate counterexamples. All tests and proofs are NOT_EXECUTED until independently recorded. This document is a proposal, not an implementation claim.
