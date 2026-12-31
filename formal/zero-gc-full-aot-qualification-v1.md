# Zero-GC and full-AOT qualification — candidate policy

Goal: Atto guest execution uses deterministic lifetime management, no tracing,
moving or reference-cycle garbage collector, and no runtime compilation fallback
in a declared full-AOT deployment. Guest heap allocation is permitted through
explicit checked arenas or ownership-managed storage; zero-GC does not mean
zero allocation. Compiler processes, host runtimes and browser JS engines may
still collect memory; disclose separately and never call the entire process
zero-GC from guest-only evidence. Native Image or NativeAOT alone is not proof
of no GC. Wasm validation/host engine tiering is not a guest compiler feature.

Proposed bounded slot model: explicit allocate, borrow, release, reclaim,
ownership move and idle. Owner plus generation authenticates the operation.
Free requires no outstanding loans; moves also require no loans and change
owner/generation. Generation saturates by retiring the slot rather than wrapping.
Allocation is quota bounded; allocation failure must publish no handle. AOT
must reject unsupported constructs rather than run a JIT/interpreter fallback.

Evidence levels: source model; real compiler admission; emitted artifact audit;
linked standalone guest execution; allocation/reclamation instrumentation;
production refinement; integrated deployment with no GC and no JIT. Preserve
separate statuses per backend and workload. Audit undefined symbols, dynamic
code-loading imports, allocator calls and host allocation paths. An empty
symbol table alone does not prove no allocation. A test harness is not a
production allocator or a runtime proof.

The SMT proof covers one atomic slot, mathematical counters with explicit
32-bit generation bound, not a graph, concurrency, allocation failure atomicity,
linearization, stack reclamation or all actor heaps. Multi-slot and borrow
identity refinement, graph ownership, cancellation and exact destructor
execution remain required. The generation width is a model parameter choice,
not a mandated wire ABI.
