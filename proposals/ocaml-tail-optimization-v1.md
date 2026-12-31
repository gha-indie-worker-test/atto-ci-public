# Tail calls, constructor completion and persistent updates

Draft for atto-lang/atto-spec#913 and #903. These are proposed review criteria. No new keyword or compiler support is claimed. Guest evidence remains NOT_EXECUTED.

## Bound the right resource

For a fixed target and profile, a stack guarantee bounds the maximum active stack attributable to the covered call chain independently of recursion depth. A growing result, queued cleanup or heap continuation can still consume memory. Report each separately against [chapter 24](../spec/24-aot-zero-gc-controlled-dynamism.md).

| Situation | Proposed decision |
| --- | --- |
| Direct recursive return | Permit frame reuse only if argument evaluation, local lifetimes and cleanup order survive. |
| Mutual recursion through a wrapper | Account for every edge on the cycle. One growing wrapper defeats a cycle-wide bound. |
| Cleanup observes the recursive result | Moving cleanup before the call changes behavior. Decline that transformation. |
| An external calling convention prevents bounded transfer | Diagnose an unmet required guarantee. Ordinary recursion may remain available outside that contract. |

## Construction interrupted halfway

Consider mapping a sequence while constructing a new one. The third callback fails after the first two have acquired owned values. Compare the callback order, observed failure, cleanup order and ownership of the input with the ordinary evaluation.

A destination under construction stays private. Release each initialized owned field exactly once and never read or drop an uninitialized slot. If the second value was transferred into an initialized field, only that field owns its release. Cancellation at the same boundary needs the same accounting. Decline the optimization if eager destination allocation could change an observable failure or publish an incomplete object.

## Persistent collection updates

The [immutable collection target](../language/persistent-immutable-collections-v1.md) exposes no in-place Vector writer. Internal storage reuse would confer no public mutation capability. A unique root can still point to a subtree shared with an older version.

| Review case | Expected observation |
| --- | --- |
| Old version retained while one element changes | Reads through the old version still return its original value. |
| A slice borrows an affected leaf | Keep the leaf valid for the loan. Copy the affected path when needed. |
| Storage comes from a frozen constant | Never overwrite the constant template. |
| Update fails after allocating a path | Preserve every still-live version and release only the newly owned partial result. |
| No observable aliases remain | Consider reuse only with valid lifetime, layout, identity and destruction order. |

## Outstanding decisions

Define the guaranteed call boundaries, permitted constructor shapes and observable allocation failures. A future review should compare baseline and optimized outcomes, effect traces, peak stack, outstanding cleanup and allocation counts independently. A successful deep run alone establishes no general bound.
