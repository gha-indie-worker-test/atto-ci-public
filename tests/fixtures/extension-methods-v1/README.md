# Extension methods v1 — TARGET fixtures

**Status: PROPOSED / NOT_EXECUTED.** These files specify the behavior proposed in [extension methods v1](../../../proposals/extension-methods-v1.md). No compiler has run them.

Each file is an independent case. `support/` holds the modules they import and is not a case. The `rule` and `expect` comments repeat the table below.

A rejecting fixture must fail for the listed reason and emit no artifact. A parse failure because `extension` is unsupported does **not** count as a pass. Where the table says "existing" or "ordinary", this proposal reuses the compiler's current diagnostic and does not name a new one.

| Fixture | Rule | Expected result |
| --- | --- | --- |
| [accept-method-call.atto](accept-method-call.atto) | C3 | Accept; `main` returns 42 |
| [accept-qualified-call.atto](accept-qualified-call.atto) | C5 | Accept; `main` returns 42 with no extension import |
| [accept-local-declaration.atto](accept-local-declaration.atto) | I1 | Accept; active in its own file; `main` returns 42 |
| [accept-import-alias.atto](accept-import-alias.atto) | I4 | Accept; alias separates two providers |
| [accept-same-name-different-receivers.atto](accept-same-name-different-receivers.atto) | I5 | Accept; keyed by receiver type |
| [accept-foreign-struct.atto](accept-foreign-struct.atto) | D1, D5 | Accept; uses public members only |
| [accept-mutable-struct-receiver.atto](accept-mutable-struct-receiver.atto) | section 7 | Accept; exclusive loan ends after the call |
| [accept-contextual-identifier.atto](accept-contextual-identifier.atto) | section 2 | Accept; `extension` is an ordinary name here |
| [reject-attachment-to-builtin.atto](reject-attachment-to-builtin.atto) | section 1 | Existing built-in attachment rejection |
| [reject-owned-receiver.atto](reject-owned-receiver.atto) | D2 | `E_EXTENSION_OWNED` |
| [reject-actor-receiver.atto](reject-actor-receiver.atto) | D1 | `E_EXTENSION_RECEIVER` |
| [reject-generic-receiver.atto](reject-generic-receiver.atto) | D1 | `E_EXTENSION_RECEIVER` |
| [reject-mutable-scalar-receiver.atto](reject-mutable-scalar-receiver.atto) | section 7 | `E_EXTENSION_RECEIVER` |
| [reject-shadow-member.atto](reject-shadow-member.atto) | D4 | `E_EXTENSION_SHADOWS_MEMBER` |
| [reject-alias-shadows-member.atto](reject-alias-shadows-member.atto) | I4 | `E_EXTENSION_SHADOWS_MEMBER` |
| [reject-reserved-name.atto](reject-reserved-name.atto) | D6 | `E_EXTENSION_SHADOWS_MEMBER` |
| [reject-private-member-access.atto](reject-private-member-access.atto) | D5 | `E_PRIVATE` |
| [reject-duplicate-name.atto](reject-duplicate-name.atto) | D3 | `E_DUPLICATE` |
| [reject-conflicting-imports.atto](reject-conflicting-imports.atto) | I3 | `E_DUPLICATE` |
| [reject-not-imported.atto](reject-not-imported.atto) | I1 | Ordinary unknown-member error |
| [reject-import-private.atto](reject-import-private.atto) | I5 | `E_PRIVATE` |
| [reject-import-kind.atto](reject-import-kind.atto) | I5 | `E_IMPORT_KIND` |
| [reject-unqualified-function-call.atto](reject-unqualified-function-call.atto) | I5 | `E_UNBOUND` |
| [reject-member-error-fallback.atto](reject-member-error-fallback.atto) | C2 | Ordinary member arity error |
| [reject-option-lifting.atto](reject-option-lifting.atto) | C4 | Ordinary unknown-member error |
| [reject-generic-late-binding.atto](reject-generic-late-binding.atto) | C4 | Ordinary unknown-member error |
| [reject-uncalled-reference.atto](reject-uncalled-reference.atto) | C6 | `E_UNSUPPORTED` |
| [reject-interface-conformance.atto](reject-interface-conformance.atto) | section 6 | Existing missing-method conformance error |

The fixtures use `import type` to select a struct, because static imports v2 has no `struct` import kind. If that spelling is not admitted for structs, change the imports, not the rules under test.

Not covered here: evaluation order, throwing and suspending bodies, incremental invalidation, hot loading, re-exports and cross-package identity. The proposal's test plan lists them.
