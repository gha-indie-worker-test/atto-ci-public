# Decision 2026-12-22 — Full-AOT, zero-GC invariant

**Status:** Normative from 2026-12-22. Closes S-15. Ratifies
[`spec/24-aot-zero-gc-controlled-dynamism.md`](../spec/24-aot-zero-gc-controlled-dynamism.md).

## Rule

Atto is **full-AOT compiled with zero guest GC for all runtimes and
implementations**. This is an invariant of the language, not a profile
preference:

1. **Guest AOT.** Every guest executable unit is compiled before
   execution. Host AOT (e.g. a Native Image containing a guest
   interpreter) is not guest AOT. Sealed full AOT forbids runtime
   source compilation, runtime method generation, unregistered class
   loading, and interpreter/JIT fallback.
2. **Guest zero tracing-GC.** All guest-owned allocations have
   compiler-checked ownership or an explicitly governed reclamation
   strategy (arenas, deterministic drop). No guest tracing collector is
   required for admitted code. This is not a claim of zero allocation
   or constant-time deallocation.
3. **Process zero-GC is a separate, stronger claim.** Managed hosts
   (JVM, .NET, JavaScript) may GC host-side even when guest arenas are
   deterministically reclaimed. Backends must state which claim they
   make; conflating them is a conformance failure.
4. **Fail before output.** A strict build rejects unsupported features
   *before* producing executable output. Silent fallback to an
   interpreter, JIT, or host GC for guest code is forbidden.
5. **Governed precompiled modules** (signed/validated manifests,
   versioned ABI, generation fencing, quiescence, rollback) are a
   separate deployment mode, not sealed AOT, and never invoke a
   runtime compiler.

## Conformance

Negative obligations: `aot-runtime-eval`, `aot-jit-fallback`,
`aot-unregistered-class`. Positive obligations require build receipts
proving no interpreter/JIT fallback for sealed-AOT builds.
