# Pipe-delimited templates and checked strings v1

Status: owner-approved design direction, draft grammar and acceptance target. No compiler execution or compatibility certification. This is additive to the existing quoted/backtick literal grammar in [chapter 16](../spec/16-lexical-and-grammar-reference.md); schema resolution follows [schema contracts v1](schema-contracts-migrations-v1.md).

## Surface grammar — owner-approved custom delimiters

```atto
const string plain = @|He said "hello". It's `code`.|;
const string numeric = @@333|A | B | C333|;
const string heredoc = @@<<EOF|
  A || B |> f
<<EOF|;
const string punctuation = @@###|A |# B###|;
const string query = sql<>"SELECT 1";
const string simple = sql<>@|SELECT 1|;
const string checked = sql<schema=Foo>@@SQL|
  SELECT first_name || last_name FROM users
SQL|;
```

At expression start, contiguous `@|` opens a simple template. Contiguous `@@` reserves the custom template introducer: read a nonempty tag followed by `|`. A tag comprises 1–64 printable ASCII bytes (0x21–0x7e) excluding backslash and pipe. Digits, punctuation, quotes, `@`, `#`, `$` and braces are otherwise allowed; no whitespace or Unicode tags in v1. Invalid, empty, overlong or unfinished `@@` openers are hard lexical errors, never annotations. Single `@name`, `@333` and `@#` retain existing tokenization; the unmerged hash-only `@#|...|#` proposal is superseded, not an alias. Unicode tag support may be considered independently.

The closing delimiter is the exact case-sensitive byte sequence `tag|`, or just `|` for the simple form. The first complete unescaped match in text mode closes the template, at any column, with no line-start requirement. Consume precisely the closing sequence; subsequent source belongs to the outer lexer. Partial matches, bare pipes, `||`, `|>` and different-case tags remain literal text in custom mode. Matching does not occur inside interpolation expressions. Tags are lexical data, not operators, names or macros.

Checked providers reuse exactly the same explicit introducers and close rules after the resolved provider/configuration prefix: `sql<>@|...|`, `sql<schema=Foo>@@SQL|...SQL|`. Existing `sql<>"..."`, configured SQL and backtick spellings remain unchanged. Earlier bare checked pipe forms (`sql<schema=Foo>|...|`) require separate compatibility reconciliation before admission, especially with Java's existing `RawStringFence` quote-and-pipe delimiters; never silently reinterpret an existing raw or checked literal. Future providers can reuse the shared lexer without becoming reserved keywords.

## Text, escapes and interpolation

Subject to existing source-admission policy (NUL, forbidden controls, malformed Unicode and disallowed source separators still reject), preserve Unicode scalar values, leading/trailing whitespace, CRLF and indentation exactly after decoding. No implicit trimming, dedenting or normalization. A pre-existing explicit checked-provider option such as `trim=true` is applied after decoding under that provider's own contract; the delimiter itself never trims. Quotes and backticks are ordinary text.

At each text-mode position apply these rules in order:

1. Match the complete closing delimiter and finish, or match `tag\|` (for a custom tag) and emit the literal `tag|` atomically. This takes precedence over interpolation even for a tag containing `${`.
2. Recognize `\\`, `\|` and `\$` as literal backslash, pipe and dollar respectively. Other backslash sequences retain both characters (a backslash at EOF does not close a template). `\${` suppresses interpolation by escaping the dollar; the subsequent brace is processed as normal text, including the ordinary close rule. This permits a trailing dollar immediately before a tag starting with `{` without accidentally opening interpolation.
3. Recognize unescaped `${` as the interpolation opener. Otherwise copy the current source unit and advance.

Example: `@@EOF|EOF\| EOF | EOF|` decodes to `EOF| EOF | `; `@@333|333\|333|` decodes to `333|`. A tag containing `${` is permitted; complete matching closes or escaped closes take precedence at the same position. A delimiter can always be encoded as data by escaping each dollar, pipe and backslash in the payload. The existing source admission, located errors, and finite scanner budgets still apply. EOF before a close is a hard error.

Unescaped `${` opens a normal Atto expression parsed to its matching `}`; nested delimiters, quoted strings, comments, nested templates and braces are governed by the actual expression lexer, not a substring search. No empty holes. Resume outer text mode only after the expression closes. Use existing explicit effects, ownership and conversion rules; no implicit suspension or arbitrary reflection. Evaluate each hole exactly once, left-to-right, using the existing checked string conversion contract. Reject invalid conversions or effects. Preserve constant-binding rules; fold only proven compile-time constants without changing behavior.

## Checked languages and safety

Checking is independent of delimiter recognition. Resolve named schema arguments statically; unknown schemas/dialects/validators fail closed. Parse literal segments with typed hole placeholders in the validator's grammar. No generic text substitution for checked values. In SQL, a static successfully validated literal may produce a string; an interpolated SQL literal must preserve a typed parameterized query representation and must not implicitly coerce into an executable raw SQL string. Reject holes in identifiers, keywords, comments, string-literal interiors, operators or other unsupported positions; never simulate parameterization by escaping text. Reuse existing typed query metadata/bindings and do not execute SQL at compile time. Dialect and schema support must be separately declared. Future JSON, regex, HTML and GraphQL validators are candidates, not newly reserved keywords or implemented features.

## Resource bounds and proof obligations

Use bounded scanner state (mode, fence length, source offset, expression nesting stack) with source quotas; a custom tag may contain at most 64 ASCII bytes and nested lexical modes at most 128 levels, or a stricter existing portable source budget (Java currently caps backtick interpolation nesting at 32, braces at 256, comments at 128 and substitutions at 1024; these must not be weakened or reset by mixed template modes). The 64-byte tag and nesting limits remain provisional resource bounds requiring cross-backend reconciliation before readiness. Reject over-budget input before unbounded allocation. Every transition advances the input or returns a result; a delimiter candidate compares at most 65 bytes (66 for an escaped close); fixed maximum makes scanning O(source length), with constant auxiliary delimiter state. A future unbounded-tag profile would require a linear-time substring algorithm. Maintain source spans for all segments and diagnostics. Source-length and output-size arithmetic must be checked. Runtime output allocation is subject to the target's normal allocator, failure and real-time constraints.

Prove or model-check progress, unique first unescaped matching fence, text/escape round-trip, mode-stack isolation, bounds, and no delimiter leakage into expressions. Model checking a finite alphabet/bound is not a proof of the full lexer or compiled guests. Formatter must retain literal bytes and delimiters (including whitespace); any interpolation rewrite needs separate semantic-equivalence evidence. Existing backtick, annotations, lambda and pipeline cases are paired controls.

## Readiness

Implement shared lexical vectors first, then parser/CST, semantic checking, AOT lowering and runtime allocation. Run identical guest inputs with positive outputs and located negative diagnostics on Java, LLVM, Wasm, Forge, .NET, Rust, Cranelift, JS, HDL and realtime profiles; explicitly mark unsupported targets. Record exact heads, trees, toolchains, stepful runs and native AOT separately. No zero-step, host-only, or draft-document result may be promoted into guest parity.

Related existing work: atto-source.java #3575 (typed SQL/JDBC bindings), atto-postgres-orm.atto #10 (typed plans), atto-source.llvm issue #186, atto-runtime.wasm issue #67, atto-source.net issue #44, and legacy oreslang-common-source #273, oreslang-source.java #448, oreslang-source.wasm #479, oreslang-source.forge #271, oreslang-source.llvm #1704. Preserve their distinct behavior and reconcile before implementation merges.
