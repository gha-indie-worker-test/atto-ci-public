# Specify hardware-aware inverted struct extensions

Status: proposed, not implemented or qualified.

## Requirements

Preserve existing inverted struct and inverted class distinctions and nominal semantics. Define optional blocked layouts, alignment, padding, stride, tail handling and explicit layout conversion; do not introduce new syntax until existing grammar is reconciled. Field views must obey owner lifetime and structural mutation invalidation. Device placement is explicit and never implies remote pointer validity.

## Integration gates

Reconcile existing specifications and open work before implementation, including atto-source.llvm#1870/#1875 and atto-source.java#1254. Preserve full AOT, zero-GC capability, actor isolation, stackless continuations and single/multithread parity. No private source export. Require exact-head executable conformance and independent review before merge. Current evidence: NOT_EXECUTED.

AI author: ChatGPT GPT-6.2 Sol.

## Reconciliation and phased admission

Retain chapters 10 and 27, not a second layout language. Existing `InvertedArray<T>` means one column per directly declared field; ordinary nested fixed records stay single column elements. Inverted structs are detached values or scoped loans; inverted classes have opaque generation-fenced identity. Never reinterpret an ordinary Array as an inverted collection or silently replace a declared SoA layout. All four physical topologies are already specified; AoSoA and SoAoS are explicit opt-in extensions, not a change to the existing source contract. Recursive inversion stays rejected pending independent semantics and conformance.

P0 admission: consume the canonical typed physical-layout v1 registry; distinguish initialized length from allocated capacity, physical extent from payload bytes and checked byte offsets from raw addresses. A compiler-owned layout/owner/epoch receipt must precede every access; the receipt is not sufficient to bypass borrow checks. An AOT vector window may touch only live rows in its loop range and one tile. Require explicit mask semantics or scalar cleanup for partial lanes; no inactive lane loads/stores, access to padding, or out-of-tile contiguous access. Prove byte contiguity and alignment independently before vector loads; use checked gathers or scalar lowering otherwise. Use the chapter 10 coarser write-granule rule for same-field conflicting loans; disjoint fields need non-overlapping physical byte footprints. Preserve trap, effect, evaluation and destruction order, and strict floating-point mode unless relaxation is explicitly granted.

P1 device target: issue typed owner-bound transfer and device access tokens; allocation survives until physical completion and all loans retire, including cancellation. Device and host identities are distinct; migrations require explicit transfer rather than pointer reuse. Guest control remains actor-turn exclusive and TenantVM authority remains separate from actor heap allocation.

## Overlap routing (2026-12-25)

[Spec #984](https://github.com/atto-lang/atto-spec/pull/984) and [#757](https://github.com/atto-lang/atto-spec/pull/757) own broad parallel/GPU assurance; this proposal narrows to inverted store admission and must reconcile those before merge. [LLVM #1870](https://github.com/atto-lang/atto-source.llvm/pull/1870), [#1875](https://github.com/atto-lang/atto-source.llvm/pull/1875), [#1876](https://github.com/atto-lang/atto-source.llvm/pull/1876) are complementary geometry, owner storage and runtime lease candidates; no replacement compiler path is proposed. Shared experiment: [common #497](https://github.com/atto-lang/atto-common-source/pull/497); fixture extension: [conformance #2392](https://github.com/atto-lang/atto-platform-conformance/pull/2392). Full overlap/diff audit remains open; no new grammar ratified or guest execution claimed.
