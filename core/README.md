# Core slice, iter and cmp — .NET Native AOT compiler tier

Compiler-owned, SHA-256-pinned `atto.core/{slice,iter,cmp}` resources embed
`slice` and `iter` from `library/atto.core/`, and `cmp` from `library/core/`.
The comparison resource combines pinned upstream scalar functions with
the existing .NET comparison exports. The lock is
[`vendor/atto-stdlib/lock.json`](../vendor/atto-stdlib/lock.json).
Existing admitted import spellings resolve to the same module. Unknown and
traversal paths fail closed.

The .NET typed source/CIL linker currently admits only a **scalar**
`int`/`bool` contract. Exposed methods are checked index/range predicates,
cursor calculations with explicitly named -1 exhaustion sentinel, min/max and
ordering. These are arithmetic policies, **not** validated memory borrows,
owned arrays, `Slice<T>`, `Iterator<T>`, `Ord` or allocation-free runtime
proofs.

The shared `slice` and `iter` in atto-common-source also have functions for
`Array<int>`. This scalar linker cannot compile those; the nominal compiler can. Module import/source
identity and typed CIL guest execution are tested in
`verification/Ores.Net.Tests/SourceModuleLinkingSelfTest.cs`. Check the
exact-head workflow output; source presence alone is not parity evidence.
