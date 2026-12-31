# Suspension effect spelling: `susp`, `suspends`, `⧖` and `∂` (v1)

**Decision:** `susp` is the preferred, canonical spelling of the suspension effect. `suspends`, `⧖` (U+29D6 WHITE HOURGLASS) and `∂` (U+2202 PARTIAL DIFFERENTIAL) are fully equivalent source-level aliases. `▽` is not an accepted marker. `#` is **not** a suspension marker. This contract changes spelling, **not** runtime behavior or effect permissions.

## Potential suspension, not mandatory suspension

The suspension effect is a **may-suspend** effect, not a must-suspend effect. A callable carrying any of the four markers may suspend its logical execution zero or more times before completing. A marked callable with no explicit suspension on a particular path (including an immediately-ready operation) is legal; the marker does not require an artificial yield, scheduler turn, task, or Future allocation. The static effect remains present even when a particular invocation finishes without suspension.

An unmarked callable may not perform explicit language-level suspension or invoke an effect-bearing callable outside an admitted effect context. Transparent runtime parking (for example, bounded standard-I/O backpressure or scheduler cooperation) is distinct from explicit language suspension and does not by itself change the callable's declared effect. This does not relax actor non-reentrancy, borrow/ownership, cleanup, purity, or capability rules.

A direct-style suspending call preserves its declared result type. Explicit task creation and an explicitly declared `Future<T>` are independent of the suspension effect. No new must-suspend keyword or conditional marker is introduced by this clarification.

### Explicit await and immediately-ready operands

The proposed interpretation of the explicit `await` admission rule is lexical: both prefix `await value` and the pipeline stage `value |> await` require an admitted suspension-effect context, even when the checked operand is a non-suspending, immediately-ready value. Readiness affects execution, not admission. In particular, constant folding or a statically untaken branch must not erase an explicit effect violation.

When an immediately-ready operand is supported, evaluation occurs exactly once and produces the declared value, without publishing a pending host request or forcing a scheduler handoff. Neither spelling grants permission to suspend while a no-yield guard is live or during cleanup. This is independent of compiler-inserted transparent cooperation.

The older Rust portable scalar identity path (atto-source.rs #631) accepted explicit unmarked integer awaits. That behavior conflicts with this lexical interpretation; migration must update its positive and negative tests together, not silently change the expected status of an existing receipt. A backend without the marked pipeline or nested-expression lowering must reject unsupported forms with a positioned diagnostic and no artifact.

| Source form | Proposed admission |
|---|---|
| `pub susp fnc f(): int { return await 42; }` | Marked immediately-ready operation; result 42, no external request |
| `pub fnc f(): int { return await 42; }` | Reject explicit unmarked await |
| `pub fnc f(): int { return 42 |> await; }` | Reject explicit unmarked pipeline await |
| `pub fnc f(): int { if false { return await 42; } return 42; }` | Reject explicit unmarked await even on untaken path |

### Execution conformance obligations

For each of the four spellings and each executable backend, test a marked callable that returns immediately; a conditional branch that skips suspension; an immediately-ready operation; and a genuinely pending operation that suspends and resumes. Assert the declared result type, result, exactly-once side effects and cleanup, and unchanged actor-turn ownership. Also verify that an unmarked caller cannot erase the static effect merely because the callee would complete immediately. Tests for runtime parking must distinguish parking from explicit suspension. Where a backend does not support the executable form, require a positioned diagnostic and no executable artifact rather than reporting parity. Parser-only checks, forced-yield mocks and zero-step CI are not guest execution evidence.

## Grammar and positions

```ebnf
susp_effect         = "susp" | "suspends" | "⧖" | "∂" ;
callable_modifiers  = [ "pub" ], [ "pure" ], [ susp_effect ] ;
named_callable      = callable_modifiers, ("fnc" | "routine"), name, signature, body ;
member_callable     = [ "pub" ], [ susp_effect ], ("mtd" | "method" | "fnc"), name, signature, body
                    | [ "pub" ], "static", [ susp_effect ], "fnc", name, signature, body ;
lambda              = [ susp_effect ], "|", [ params ], "|", [ ":", type ], "->", lambda_body ;
callable_type       = [ susp_effect ], "fnc", "(", [ types ], ")", "->", type ;
```

The word modifiers must be **whole identifier tokens**, not prefixes: `suspicious` and `suspπ` are unrelated identifiers. The two Unicode symbols are exact standalone effect tokens; never normalize lookalikes or rewrite strings/comments. Trivia and whitespace between tokens are insignificant; neither whitespace adjacency nor Markdown context changes the grammar. All four spellings map to one AST **suspending** flag. The source spelling must not affect overload resolution, ABI identity, permissions, scheduling, or code generation.

```atto
pub susp fnc fetch_data(): int { return await 42; }
pub suspends fnc old_fetch(): int { return await 42; }

define class Client as
    susp mtd read(): int { return await load_data(); }
    static susp fnc connect(): int { return await 42; }
end

const callback = susp |v| : int -> await process(v);
const callback_type: susp fnc(int) -> int;
pub susp fnc *gen values(): Generator<int> { yield 42; }
```

`*gen` and `gen*` generator spellings have their **separately defined** grammar. Suspension and generation are independent semantic dimensions: a generator does not become suspending merely from its generator marker, and `susp` does not make a callable a generator. Generator lowering must not silently drop either property.

## Canonicalization and diagnostics

* The formatter emits `susp` by default for all supported syntactic positions, including lambda literals and callable type annotations. A long-form style option may emit `suspends`. Formatting must be idempotent, preserve comments and source meaning, and ignore string literals.
* All four spellings are **mutually exclusive aliases** of one marker. Duplicate markers (including `susp susp`, `suspends susp`, `susp suspends`, `susp ⧖`, `⧖ ∂`, or `∂ ∂`) are compile errors. Do not silently deduplicate them.
* `pure` combined with any of the four spellings must be subject to exactly the same `pure`-effect compatibility rule; existing `E_PURE` restrictions must not be bypassed by the alias.
* The marker may only appear where the grammar admits a callable effect. A bare `susp`, `susp |...|` in a non-lambda position, or `susp int` in a type position is an error; do not treat it as a variable name or reinterpret it as a non-suspending callable.
* Suspension checking is unchanged: `await` requires the appropriate suspending context; invoking a suspending callable obeys the existing effect and awaiting rules, including on immediately-ready results. Do not silently erase suspension from callable types or higher-order values.
* A `susp fnc(...)->...` type is **distinct from** `fnc(...)->...` in effect identity. Accepting a source annotation does not imply executable closure lowering. Any backend without verified suspension-capable closures must reject attempted execution with a typed diagnostic, never pretend the effect is absent.
* The `#` character retains any other independently specified uses and **never** acts as this modifier. A line beginning `# ` is a Markdown heading unless fenced, which is one reason it is excluded from AttoLang suspension syntax.

## Conformance matrix

| Source | Expected |
|---|---|
| `pub susp fnc f(): int { return await 42; }` | accepted wherever long form works |
| `pub suspends fnc f(): int { return await 42; }` | same AST effect |
| `pub ⧖ fnc f(): int { return await 42; }` | same AST effect |
| `pub ∂ fnc f(): int { return await 42; }` | same AST effect |
| `pub ⧖ ∂ fnc f(): int { return 42; }` | duplicate modifier diagnostic |
| `pub pure ∂ fnc f(): int { return 42; }` | existing purity gate |
| `pub ▽ fnc f(): int { return 42; }` | rejected lookalike |
| `susp mtd f(): int { return await 42; }` | method effect |
| `static susp fnc f(): int { return await 42; }` | static method effect |
| `susp |x| : int -> await x` | lambda with suspending effect |
| `susp fnc(int)->int` | effect-bearing callable type |
| `pub susp fnc *gen g(): Generator<int> { yield 42; }` | generator marker preserved |
| `pub susp suspends fnc f() {}` | duplicate modifier diagnostic |
| `pub suspends susp fnc f() {}` | duplicate modifier diagnostic |
| `pub pure susp fnc f() {}` | existing purity gate |
| `susp int` | invalid type, no fallback |
| `suspicious` | not a keyword prefix |
| `# |x| -> x` | not suspension syntax |

## Implementation / availability boundary

The language contract is **normative**; it does not certify any backend. An implementation must verify parser/AST equality, formatter idempotence, effect diagnostics, typed callable identity, generator coexistence, positive/negative source fixtures, guest execution when supported, and compiler/backend parity separately. In particular, the Rust browser compiler's async implementation is a draft integration branch; its existing lambda implementation may be syntax-only and may reject executable closures. Do not count successful parse-only tests as suspension-capable callable execution.
