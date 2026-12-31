# Unparenthesized invocation v1

Status: language-owner-directed TARGET (2026-12-15), [issue #850](https://github.com/atto-lang/atto-spec/issues/850). Parser, formatter and guest evidence remain NOT_EXECUTED.

## Contract

A function or method may be invoked with a nonempty comma-separated argument list without parentheses or a new signifier. `foo 4, 5, 8;` and `foo.call 4, 5, 8;` are accepted alongside their existing conventional forms. This is syntax sugar only, not an application operator or currying mechanism. No @, dollar, bang or keyword is introduced.

The containing statement MUST have an explicit semicolon. Newline, EOF, a closing brace, a comment containing a semicolon, and an enclosing argument comma cannot terminate the statement. A grouped bare call, e.g. `(foo 4, 5, 8)`, ends at its own matching parenthesis and may occur in a larger expression; the containing statement still follows its normal terminator rules.

## Proposed parser boundary rules

- Recognize a bare call in an invocation-enabled statement expression position (standalone, initializer, return) or explicitly grouped expression. Parse the callee using ordinary name, member and generic resolution. Separate the callee and first argument with lexical whitespace; comments/literals are handled by the existing lexer.
- A bare argument list has one or more complete expressions separated by top-level commas. Ordinary balanced explicit calls, groups, literals and operators inside arguments retain their existing grammar. The final argument consumes its ordinary expression before the enclosing bare-call delimiter. Group a bare call to use its result as an operand.
- Do not use type lookup to decide expression boundaries. Preserve existing valid declarations, callable references, member access, conventional calls, and binary operators. An operator-leading first argument that conflicts with ordinary expression parsing must use conventional invocation; do not reinterpret `foo + 4` as a call.
- Nested bare calls require explicit grouping: `foo 4, (bar 5, 6), 8;`. `foo bar 4, 5;` is not a valid nested call. An argument comma of an existing conventional call is not sufficient to delimit an ungrouped bare call. Zero-argument calls retain `foo()`.
- Named runtime arguments use the existing colon form, generic parameters retain existing grammar. Existing arity, receiver lookup, effects, ownership, borrow and type checks apply without exception. Evaluate callee/receiver and each argument exactly once under the ordinary call evaluation contract. Normalize to the same call AST/HIR, with source locations retained for diagnostics.
- Remaining conflicts (including specialized syntax, unary arguments and trailing-comma policy) must follow existing grammar; do not silently change valid source meaning. Report unresolved conflicts before widening acceptance.

## Formatter

Recognize actual grammar context; a regex on adjacent words cannot reliably distinguish a typed declaration from an invocation. Check original tokens before any legacy semicolon insertion. Diagnose an unterminated recognized bare invocation rather than silently adding a terminator at an ambiguous position. Preserve invocation style, comments, literal bytes, and grouping; require token/AST round-trip and idempotence. Multiline calls require the same semicolon as single-line calls.

## Verification

The accompanying registry contains source fragments with declared context-dependent names/types; it is not a set of standalone programs or proof of compiler acceptance. Wrap positive cases in real typed fixture programs; compare normalized call HIR and observable behavior against the conventional-call equivalent. Negative cases require a genuine grammar diagnostic, not merely an undefined symbol. Add source-order side-effect and ownership/effect equivalence tests. For every backend separately report exact source SHA, actual commands, exits, positive/negative counts and AOT evidence where relevant. No host-only check certifies guest support.

## Existing narrower profile and migration

Rust main already contains `parse_bare_root` and `tests/bare_callable_root_v1.rs` for statically resolved scalar callable values with a special `.call` spelling; it deliberately rejects multiline arguments and ordinary nominal `.call` dispatch. The general owner-directed target extends that narrower profile, not its established binding rules by accident. Preserve the existing callable-value alias behavior unless explicitly changed; add ordinary direct/nominal resolution with equivalent conventional-call semantics, without letting an internal callable marker intercept nominal methods. Existing same-line rejection tests must be revised only when equivalent positive execution is demonstrated. Audit each backend independently.

The existing `formal/bare-call-comma-boundaries-v1.mjs` covers comma ownership. The complementary [terminator model](../formal/unparenthesized-invocation-terminators-v1.mjs) enumerates 99,995 abstract token sequences (33,330 accepted, 66,665 rejected), one to four arguments over ten shapes, and detects six mutation classes: newline, comment, brace, inner comma flattening, EOF, and ungrouped outer argument acceptance. It assumes preclassified tokens and known expression context. The model does not establish real lexer/parser correctness, general expression precedence, type resolution or guest execution.
