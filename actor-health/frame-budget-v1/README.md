# Scalar actor frame budget v1

The same vectors drive two compiler adapters. A successful receipt is required for each admitted turn. Zero depth denies the first turn. A lifetime cap N admits N turns, then causes an actor-local panic. The failed instance must reject further mail and a live peer must subsequently return 42. The 65-turn controls distinguish a missing lifetime cap from the maximum explicit cap of 64.

Run from this directory with Node 24. Supply a JS checkout or a native LLVM checkout with its built compiler.

```sh
node run.mjs js /path/to/atto-source.js
node run.mjs llvm /path/to/atto-source.llvm /path/to/build/oreslang-llvmc clang-18
```

The JS adapter imports the generated trusted worker module and calls its route ABI. The Linux LLVM adapter links generated handlers with the real runtime under ASan and UBSan. The host driver wraps main to sequence by receipts and checks supervisor notices after shutdown. JS uses the worker panic metadata and terminal error. The two adapters use backend-specific actor syntax and share the policy text. They do not establish identical source grammar, recursive stack bounds, suspended-task parity, or native crash containment.

New adapters must execute all vectors, including invalid policies with no artifact produced. Missing adapters and unexecuted cases provide no evidence of support.

## Source and library boundaries

The primary JS fixture follows [guarded inline state](https://github.com/atto-lang/atto-spec/blob/a37ca67490aa21c9ea5ccad0811dcfed49fb30c8/language/actor-attached-state-and-lifecycle-v1.md).
It drains the first guest send before further routes. Publication uses a copied scalar
outside both guards. Four compiler refusals cover missing effects, direct field access
inside the write guard, readonly mutation and missing initialization. The old JS
field syntax runs separately as a regression control. LLVM on_message is also a
backend-specific adapter. Neither adapter certifies identical source or full guest AOT.

The frame annotations are backend extensions here. Exhaustion occurs during
processing of an admitted turn. Subsequent rejection checks closure as described
in [actor health admission](https://github.com/atto-lang/atto-spec/blob/a37ca67490aa21c9ea5ccad0811dcfed49fb30c8/language/actor-health-admission-v1.md).
This does not test pre-admission denial or settlement of queued mail.

These are hosted actor applications. The actor platform is outside core, alloc
and std under [the shared library plan](https://github.com/atto-lang/atto-common-source/blob/62e56dff9f4d93e5fc30b145763f19939f8624b7/docs/STDLIB_SHARING_PLAN_V1.md).
Core requires no heap or host, alloc requires an explicit allocator, and std
requires a hosted target. Worker stdout is adapter evidence only and does not
qualify the separate core-alloc-std-v1 guest fixtures.
