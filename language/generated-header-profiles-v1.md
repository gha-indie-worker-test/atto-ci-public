# Generated Atto header profiles (proposal)

Extends [native header-based separate compilation v1](native-header-linking-v1.md), parent #716, merged design PR #720. Naming below is a proposal, not an accepted replacement for that draft.

## Artifacts

- `.atto`: implementation.
- `.attoh`: proposed canonical native declaration-only interface generated from resolved, checked exports; no preprocessing or executable initialization.
- `.atto.h`: proposed C/C++ interoperability output containing only explicitly supported C ABI exports. This differs from the earlier proposed native extension in v1. No existing native spelling is removed; adoption and migration require a separate decision. If an `.attoi` implementation exists, treat it as a candidate migration input, not an automatic alias.
- `.attoabi`: proposed canonical machine-readable contract, with target/profile/version, exported symbol identities and representations. Textual and machine-readable views must derive from the same checked export graph. Reject inconsistent views.
- Native shared/static artifacts are target-specific. Headers are not binary compatibility guarantees.

## Generation and consumption

Resolve all types, aliases, effects, ownership obligations, qualified identities and representation constraints before extraction. Deterministically order exports and reachable public type declarations. Reject unresolved/private types that cannot be expressed as approved opaque handles. Never publish implementation bodies, private constants, source paths or compiler-dependent addresses. Public constants that are compile-time inputs are explicit interface dependencies. Generic functions require an explicitly supported concrete instantiation or a separate future generic distribution contract.

A consumer selects the provider using the build's explicit package and library selection, loads declarations without executing provider code, type-checks calls, then lowers the same checked ABI contract for static or dynamic linkage. A generated C header must compile as C and C++, use explicit-width types, platform calling convention/export macros where necessary, and never silently erase Atto effects or ownership: use approved adapter contracts or reject unsupported exports. No exception unwinding or implicit allocator ownership transfer across ABI boundaries.

Proposed driver interface (not implemented by this document): `--emit-header=atto|c`, `--emit-shared`, `--link=static|dynamic`. Exact CLI syntax requires coordination with launcher/compiler contracts.

## Incremental rebuild and replacement

Separate semantic interface identity, target-specific ABI identity, and artifact content identity. Cache consumer compilation against all used semantic contracts and compiler/configuration dependencies; cache linkage against the selected ABI and link inputs. A body-only compatible change may avoid consumer recompilation but requires renewed artifact verification, and relinking if platform packaging/link metadata changes. Static consumers must relink for implementation changes. Additive exports are compatible only when existing required declarations remain identical and name/overload resolution is unchanged. Public constant, layout, ownership, effect, runtime version and calling convention changes invalidate affected consumers. Runtime replacement between process executions only; no live unloading claim.

## Qualification gates

1. Generate header and provider binary from actual Atto source; compile a separate Atto consumer with provider source unavailable; execute the linked program.
2. Produce deterministic headers in different build directories; compare bytes and canonical ABI identity; body-only changes preserve interface identity.
3. Replace a compatible shared implementation without recompiling the consumer; demonstrate changed behavior. Verify static counterpart requires relinking.
4. Reject changed signatures, layouts, targets, ownership, effects, unknown schemas and missing exports; verify failure occurs before publication/execution.
5. Exercise native LLVM/Forge/Cranelift producer-consumer matrix (nine ordered pairs), separately for static and dynamic linkage. Do not count C-only fixtures as native Atto header parity.
6. Compile generated C header under both C and C++ and link/execute consumer on the supported target. Expand bool, f64, aggregates and opaque handles only after implementation-linked tests.
7. Prove canonical identity stability under irrelevant source changes and admission implies all required compatibility predicates; show weakened-predicate counterexamples. Model proof is not compiler proof; connect predicates to real importer and linker tests.

Status: design only. All new gates, compiler changes and proofs NOT_EXECUTED. Existing scalar experiments do not qualify this proposal as implemented.
