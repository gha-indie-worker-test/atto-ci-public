# Static modules, effect boundaries and one-shot continuations

Draft for atto-lang/atto-spec#912 and #903. All extensions below are proposals. No handler or module syntax is introduced. Guest evidence remains NOT_EXECUTED.

## What a module exports

[Chapter 09](../spec/09-modules-and-aot.md) describes a named namespace and visibility rules. [Chapter 23 on nested ADTs](../spec/23-functors-and-nested-adts.md) describes mapping over data. Neither example establishes parameterized modules.

Consider two storage providers whose private keys both occupy one integer. Clients may pass each key back to its own provider. Equal layout alone cannot justify using the key with the other provider. Importing the same declaration under two aliases must preserve its identity. For repeated applications of a proposed module functor, whether output types are shared or fresh remains an owner decision.

## Separate compilation and specialization

| Change | Proposed dependency treatment |
| --- | --- |
| Equivalent named type arguments appear in another order | Resolve by declaration order before comparing specialization identities. |
| An exported callback gains a suspension effect | Recheck dependent callers even if the machine calling convention stays the same. |
| A private body changes | Rebuild consumers that embedded that body through inlining or specialization. Reuse other results only with unchanged dependencies. |
| A provider changes layout across generations | Revalidate linked layout assumptions and keep live handles bound to their original generation. |

For sealed AOT, resolve the finite set of providers and reachable specializations before execution. A missing target cannot silently trigger runtime compilation.

## Callback and handler boundaries

Under the proposed contract, binding some arguments explicitly produces a callable that retains the remaining parameters, captured ownership and latent effects. Omitting an argument alone does not request currying. A suspending callback cannot fill a synchronous mapping slot through partial application, a wrapper or a simulated provider. Keep suspension distinct from returning a future as data.

## Who owns cleanup during cancellation?

Read alongside [effects and lifetimes](../spec/23-effects-and-lifetimes.md). A one-shot token authorizes at most one resume. The captured obligations require exactly one disposition.

| First event | Later event | Expected result |
| --- | --- | --- |
| Cancellation retires a pending token | Completion arrives | Ignore the stale wake. Release captures once after outstanding access ends. |
| Resume claims the token | Cancellation arrives | The resumed computation owns cleanup. Deliver cancellation through its normal contract. |
| Resume claims the token | Duplicate completion arrives | Prevent a second entry and a second release. |
| Handler abandons a pending token | Scope exits | Require explicit retirement or a defined scope cleanup rule. |

A new suspension creates a distinct token. Replaying a clock or I/O trace must preserve those identities, ordering and declared effects. Open questions include abandonment policy, cancellation delivery points and which effects may be handled.
