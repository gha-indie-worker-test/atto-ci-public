# Structural modifiers v2 — candidate owner-directed extension

Status: TARGET ONLY. This extends [structural tilde v1](structural-tilde-v1.md) and does not certify a compiler. Preserve the existing member-witness, tuple arity, brand/visibility, ownership and type/value-pattern distinctions.

| Mode | Type checks | Value checks | Extra accessible fields |
|---|---|---|---|
| `~T` / `structural T` | yes | no | allowed |
| `~(+)T` / `structural[+] T` | yes | yes | allowed |
| `~(-)T` / `structural[-] T` | no | no | allowed |
| `~(!)T` / `structural[!] T` | yes | no | forbidden |
| `~(!+)T` / `structural[!+] T` | yes | yes | forbidden |
| `~(!-)T` / `structural[!-] T` | no | no | forbidden |

Type-position grammar extension: after tilde, recognize a complete parenthesized modifier group (one of !,+,-,!+,+!,!-,-!); after keyword recognize the same set inside brackets. Empty/duplicate/conflicting flags, missing target, and wrong delimiters reject. Canonicalize ! first. Whitespace and comments do not change AST semantics. Grouped type targets are allowed: `~(!-)(Point)` and `structural[!-] (Point)` normalize to the same typed AST. Disambiguate signed singleton probes such as `~(-1)` using the numeric token, not source adjacency; syntax acceptance is not semantic structural-domain admission. Do not restore obsolete tilde constructors or expression projections. Preserve `on is ~Type` versus `on ~value`; plus in a type position requires explicit value constraints, never constructor defaults. Preserve existing bare structural value patterns and wildcard behavior. Reject unsupported modifier domains until specified.

For finite named accessible rows let R be required names, D all allowed names including optional, A actual accessible names. Match iff R subset A, closed implies A subset D, typed implies compatible types on present declared fields, and value implies typed value equality for all constrained present fields. Present None differs from absence. Explicit nested constraints remain independent; outer closed does not silently close children (candidate policy). Existing nominal receivers and actor lifecycle entrypoints remain unchanged. All six modes are readonly unless a separate checked mutable projection contract is approved.

## Projection and lowering safety

A structural witness MUST validate object identity, generation, actual layout and field identity, bounds, access visibility, live loan, actor domain and shape epoch; typed operations require a compatible type or a checked narrowing. Value operations additionally require pure comparable values and value equality, not pointer identity. No private inspection, implicit getter calls, raw nominal pointer casts, unchecked writes, loan escape, stale witness reuse or silent copy/move. Shape mutation, actor switch, suspension, release, move, deallocation or layout upgrade must invalidate affected proofs or be prevented by an equivalent stabilizing lease. AOT may eliminate checks only when it proves equivalent guards and invalidation invariants. Use nonwrapping or otherwise fenced generations/epochs. A failure must not emit an unchecked guest artifact.

Run `node conformance/structural-modifier-safety-v2.mjs` for host-only exhaustive Boolean guards, transition abstraction, and row cases. It is not a proof of memory representation, real lexer/parser, ownership checker, runtime, guest output or compiler parity. Each backend must test real ASTs and guest behavior on exact head/tree with independent review. Related work: #36 (v1 historical), #38 (removed constructors), #273 (brand identity), #328 (alias signatures); compiler integration overlaps require semantic reconciliation before merge.
