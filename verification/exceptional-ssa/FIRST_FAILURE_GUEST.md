# Exceptional SSA: first-failure guest correspondence v1

This executable test is a restricted checked-i64 correspondence slice for the
abstract exceptional-SSA proof. Three ordered arithmetic stages exercise
normal publication, early overflow recovery, and nonmatching division-by-zero
propagation. A later fault must not override an earlier one. Independent BigInt
arithmetic checks every intermediate, not just the final result.

The dynamic lane uses nine signed boundary values in four argument positions and
three initial output sentinels, with three expression shapes. All lanes also
compile 36 identical closed source programs. Rust-Wasm observes the ABI output
slot and status; Cranelift and LLVM link emitted native objects to a small C
observer and compare both output and status. JavaScript executes emitted ESM
and observes the actual guest return/error, not an output slot. LLVM is closed
source only. Native observer builds use O0/O2; these are observer optimization
levels, not independently optimized compiler implementations.

Three oracle mutation controls check early zero-divisor evaluation, overly broad
catch, and unchecked intermediate overflow. These are oracle controls, not
mutants of production compilers. No arbitrary CFG, actor, effect, or full compiler
refinement claim. Tests require actual compiler binaries (JS: program-v2.mjs).
