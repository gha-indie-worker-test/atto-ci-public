# P0 visibility qualification — draft proposal

Tracks https://github.com/atto-lang/atto-spec/issues/998 and #2356.

## Scope
Build executable multi-file multi-package fixtures for same namespace, sibling namespace, foreign package, private member, protected receiver, final assignment, forged identity, alias, reexport, generic, reflection, FFI, hotload. Positive controls and negative diagnostic/no artifact oracles.

## Existing authority
Spec #9, #68, #99, #102, #108, #277, #311 and language/visibility-linkage-and-final-v1.md. Preserve private defaults, pub[pkg], pub, export, internal, external, protected and final as distinct semantics. No implicit promotion or public native ABI from source exports.

## Acceptance matrix
| Consumer | Namespace-private | pub[pkg] | pub exported |
|---|---|---|---|
| Same namespace | accept | accept | accept |
| Sibling namespace same authenticated package | reject | accept | accept |
| Different package | reject | reject | accept |

Class-private requires class scope; internal requires lexical source module. Enclosing visibility and explicit export gates apply. Unsupported profiles fail closed. Test static/dynamic linkage and dispatch without weakening ownership, actor isolation, full AOT or zero-GC. Audit existing PRs before implementing. Require exact-head positive and negative compiled guest evidence; no source-only test substitution.

Status: design-only, NOT_EXECUTED. No merge before independent review. AI provenance: ChatGPT GPT-6.2 Sol.
