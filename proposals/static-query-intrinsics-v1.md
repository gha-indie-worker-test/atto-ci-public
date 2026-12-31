# Static query intrinsics v1 — candidate contract

Owner-approved spellings: `nameof! x` and `sizeof! x`. All detailed rules below are proposed for review. These are compile-time queries, not runtime reflection, macros requiring evaluation of guest operands, or runtime compilation. Reconcile existing type-position `typeof(binding)` (#51) rather than changing it.

## Initial surface

```atto
const v := "foo";
const alias = v;
const a = nameof! v;
const b = nameof! alias;
const n = sizeof! int;
const m = sizeof! (v);
```

The lexical names are "v" and "alias"; the Pair key remains "v" in both bindings. Size is determined from the selected target representation, not the compiler host, or the length of the string/payload.

- `nameof! identifier` and `nameof! (identifier)` resolve an existing lexical value binding; emit its declared spelling as an immutable string literal. Unresolved, ambiguous, or non-binding expressions reject. Member/path and overload-family names are deferred until specified. No argument evaluation or move/borrow operation occurs. Preserve ordinary Pair projection and alias identity.
- `sizeof! Type`, `sizeof! binding`, and `sizeof! (expression)` query the complete static representation of the type or value expression. A reference binding queries its reference representation, not referent size; value storage includes ABI padding. No traversal, allocation or runtime length inspection. Reject unresolved generic, unsized or target-unsupported representation until statically resolved; type/value namespace ambiguity must be resolved by existing language rules or diagnosed. A parenthesized expression is fully name-resolved and type-checked without emitting its effects, moves, loans or evaluation. Do not allow an otherwise ill-typed expression to pass because unevaluated. No guest side effect occurs even if a well-typed operand would call an effectful function.
- Operand grammar: compiler-owned contiguous bang token followed by one name/type atom or parenthesized operand; compound value expressions require grouping. Do not steal ordinary identifier calls, ownership bang operations, unary negation, or `::(...)`. Preserve formatting and target identity. Type grammar and precedence require parser audit; no silent token rewrite.
- Return size as a target-independent language unsigned integer type capable of representing all admitted object layouts; exact type spelling is unresolved and must be agreed with the canonical core integer definitions before admission. Layout is computed from the final target ABI after generic substitution; distinguish data size, reference width, alignment and object header. No accidental host `sizeof`, unsafe hard-coded width, or VM object estimate. Unknown/dynamic layout rejects in strict profile.
- Lower typed NameOf and SizeOf queries to constant IR after semantic and layout resolution, before executable code generation. Embed string bytes in immutable program data or another proven equivalent zero-GC representation. No runtime name lookup, managed string construction, guest JIT or host reflection fallback. A zero-GC profile rejects if the target lacks a verified representation. Name capture and Pair construction remain distinct.

## Conformance obligations (NOT_EXECUTED)

| ID | Expected result |
|---|---|
| SQ-01 | Identifier v, alias, same spelling in nested lexical scopes: declared name; unchanged Pair key |
| SQ-02 | Shadowed local and unicode legal identifier: resolved spelling per lexer contract |
| SQ-03 | Unknown name, literal and compound nameof operand: diagnostic; no guest artifact |
| SQ-04 | Primitive sizes on pinned 32/64-bit target profiles: exact ABI oracle, not host width |
| SQ-05 | Padded value struct vs reference to class: distinguish inline layout and handle width |
| SQ-06 | sizeof! (effectful_call()) has no invocation; invalid argument types still reject |
| SQ-07 | sizeof! on live affine binding does not consume it; subsequent legal use succeeds |
| SQ-08 | Resolved generic size and unsupported/unresolved layout: target constant or diagnostic |
| SQ-09 | Ordinary functions named nameof/sizeof if legal, other bang operators, formatter/reparse: no regression |
| SQ-10 | Inspect emitted IR and actual closed AOT guest; no query runtime call or attributable GC allocation |

Start with lexical name and scalar sizes; expand to aggregates only after layout/ownership parity. Shared tests must execute unchanged source against real compilers, verify exact SHA, positive outputs, negative diagnostics/no artifact, target ABI and allocations. Managed/JS host GC is not automatically eliminated by static evaluation. No backend is certified by this proposal.

Follow-up proposals: `typeof!`, `alignof!`, `offsetof!`, `sourceof!`, `fields!`, `effects!`, compile-time assertions and descriptors. Keep existing syntax/semantics until explicitly reconciled. Resource-bounded comptime, effect contracts and typed macro expansion remain independent.
