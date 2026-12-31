# Draft: systems programming capabilities

Tracking: https://github.com/atto-lang/atto-spec/issues/856

Design umbrella: C/C++ systems programming capabilities, integrated with existing Atto semantics rather than new parallel mechanisms.

P0: deterministic ownership-aware destruction including partial initialization and unwind; moves and borrow-checked views; explicit ABI/layout/alignment/padding; freestanding profiles; actor-local allocators; deterministic bounded compile-time evaluation; checked arithmetic and explicit wrapping/saturating alternatives.
P1: constrained generics, static dispatch, multidimensional views, lazy ranges, expression fusion, typed compile-time reflection, portable SIMD, atomics and memory ordering, gated hardware intrinsics.
P2: PGO/LTO, NUMA placement, cache-aware containers.
Contracts: allocation-free, no suspension, no blocking, bounded stack/iteration, no throw/raise/panic, no dynamic dispatch, no large copies, no GC, no shared mutable access; timing bounds require explicit hardware and scheduler assumptions. Integrate with existing annotations/effects. Isolated actors must not share guest backing memory; supervisor lifetime independent.
Library layering: core allocation-free, alloc OS-independent, std platform integration. Mini inclusion only through explicit profile decisions.
Acceptance: inventory existing features first; positive/negative guest fixtures; layout/ABI probes per target; destructor exactly-once and borrow lifetime checks; differential observable behavior; model checking with stated bounds and assumptions; reject unsupported target features explicitly. No parity claim without executed exact-head evidence. Syntax and API details remain draft.

## Evidence policy
Distinguish specification, model, compiler and guest execution evidence. An unexecuted fixture is NOT_EXECUTED, never PASS. Optimization claims require inspection or measurement against an explicit baseline; semantic equivalence alone is insufficient.
