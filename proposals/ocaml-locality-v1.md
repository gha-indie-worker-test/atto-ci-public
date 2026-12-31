# Locality, ownership and representation

Draft for atto-lang/atto-spec#911 and #903. No new qualifiers or grammar. Guest evidence remains NOT_EXECUTED.

## What a value can outlive

Use [inferred lifetimes](../spec/27-inferred-lifetimes.md), [ownership vocabulary](../language/ownership-vocabulary-v1.md) and [effects and lifetimes](../spec/23-effects-and-lifetimes.md) together. A fixed binding can still point into mutable storage. A sole owner can still have an outstanding loan. Neither property alone authorizes transfer or relocation.

Consider an actor that receives bytes and passes a borrowed slice to a decoder. The resource at risk is the backing buffer, even if the slice itself fits in registers.

| Change in use | Proposed review outcome |
| --- | --- |
| Decoder reads synchronously and retains nothing | End the loan after its last use, including deferred cleanup. Placement remains a separate decision. |
| A callback stores the slice inside a returned object | Trace through the object and callback to the buffer. Reject escape beyond the lease. |
| A suspended task keeps the slice | Require a permitted loan across suspension and a backing region that survives every resume and cancellation path. |
| Another actor receives a descriptor | Copying the descriptor leaves its backing storage aliased. Require a permitted transfer, independent copy or authorized immutable sharing of the reachable graph. |
| A foreign operation still holds the address when cancellation wins | Delay reuse until the operation can no longer access storage. Pinning alone provides no lifetime extension. |

## Resource accounting

A linear obligation requires one discharge on each applicable exit. A transfer passes that obligation to the recipient. The sender cannot release it a second time. An affine value permits at most one consumption. Its resource contract still determines what happens when it goes unused. Review normal return, rejected transfer, failure and cancellation separately.

## Distinct claims under [chapter 24](../spec/24-aot-zero-gc-controlled-dynamism.md)

- A guest arena may allocate and reclaim memory without tracing. This can satisfy guest zero tracing-GC while failing an allocation-free requirement.
- An allocation-free claim needs a defined scope covering transitive helpers, closure storage, error paths and cleanup. An unknown call leaves the claim unproven.
- Process zero-GC also covers the host, runtime, libraries and FFI. A guest-only measurement cannot establish it.

## Representation review

For a flattened optional payload, distinguish absence from every valid value, including zero. Require evidence of a spare representation before removing a tag. Record size, alignment, offsets, calling convention, pinning and cleanup per target. Preserve observable identity across external calls. When only an optimization lacks evidence, retain a safe representation. If a requested profile requires the missing guarantee, diagnose the limitation.

Open questions include the supported suspension loans, the precise allocation accounting boundary and which layouts are stable across module versions.
