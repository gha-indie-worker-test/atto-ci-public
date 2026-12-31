# Checked template literals and optional pipe fences v1

Status: owner-directed syntax target; proposed detailed fence, configuration and migration rules; compiler support NOT_VERIFIED.

## Surface syntax

```atto
x<trim=true>|'select * from foo'|
x<trim=true>'select * from foo'
x<>"select * from foo"
sql<Postgres, trim=true>"SELECT id, total FROM orders"
json<AppConfig, trim=false>|'
    {"port": 8080, "enabled": true}
'|
```

Providers are imported names, not reserved keywords. The angle list is mandatory even when empty. Positional type arguments precede named compile-time constant options. Reject duplicate or unknown options, nonconstant option values and unresolved providers. Parse nested types with the existing type grammar; do not globally retokenize comparison operators or generic closers. Only commit to the contextual provider expression in an expression position when the complete angle list is immediately followed by a literal opener. After recognizing a provider opener, malformed content must fail rather than fall back to an ordinary string.

## Optional raw fences

Ordinary single and double quoted strings and existing backtick templates retain existing escape and interpolation semantics (see atto-common-source #116). In a literal-start position, one or more contiguous pipes immediately before a quote introduce a raw fence. All three quote characters are accepted. The closing delimiter is that same quote followed by an exact maximal run of the same number of pipes; a different count is content. A following pipe operator therefore needs whitespace. A quote, a pipe, a backslash, or a different closing sequence alone never terminates a fence. Fences work independently of providers. Do not retokenize existing pipe/Record/lambda syntax outside a literal-start position. EOF before closing is an error, not a partial value.

```atto
let message = |'single ', double ", backtick `, slash \\'|;
let nested = ||'a shorter closing sequence: '| is content'||;
let query = sql<Postgres, trim=true>|'
    SELECT id FROM "orders" WHERE status = 'active'
'|;
```

Proposed portable scanner limits: at most 32 fence pipes; count source bytes against the existing compilation input budget, fail closed on over-budget input; never silently truncate. Scan in linear time and preserve source span and raw bytes after normal source encoding validation. No newline or backslash normalization inside raw fences. For quote-only strings, retain existing lexer semantics. The owner-selected syntax does not by itself ratify these detailed limits.

## Configuration and lowering

Proposed defaults trim=false, dedent=false. trim removes only ASCII space, tab, CR and LF at the ends, after decoding, before provider validation; dedent is reserved pending a separate portable indentation contract. Raw fences default to no interpolation; preserve existing unfenced backtick behavior. Checked providers may opt into typed interpolation through an explicit interpolate=true only when supported; otherwise diagnose unsupported options. Never treat interpolation as source text in a checked SQL provider. Existing named SQL parameters remain canonical in the first implementation; any future typed interpolation must bind values separately and reject unsupported grammar positions. No implicit fallback to unchecked String. Provider result is a declared type, and unsupported dialects or schema types fail explicitly. trim cannot change the chosen dialect or provider identity.

Existing Java checked SQL checker #2137 and JDBC bridge #3575 are complementary; reuse their existing typed parameter metadata and keep their legacy adjacent sql literal accepted during migration. No removal of legacy syntax in this slice. Compiler providers must be deterministic, bounded and free of ambient I/O, network, clock, randomness or database connections. Schema metadata is explicit build input, not a live database attestation. Formatting preserves raw content and never chooses a colliding fence.

## Formatter and contextual parser admission (candidate clarification)

An already valid raw fence is an opaque token during formatting. Preserve its payload bytes, including CRLF and whitespace; never apply trim/dedent to source text as a formatting operation. A future canonical encoder may choose the smallest available pipe count (1..32), breaking ties by single quote, double quote, then backtick. A delimiter is unavailable precisely when its quote occurs in the payload followed by a maximal run of exactly that count. Reject re-encoding if all 96 delimiters collide; do not emit an unchecked or lossy fallback. An already valid raw spelling has at least its original delimiter available. This is a candidate formatting policy, not a required change to quote spelling.

The formatter must not use payload-only fence detection to decide whether source syntax is a literal. For example, a Record opener `{|` followed by an ordinary quoted key and a pipe-delimited lambda are not raw fences. Context-sensitive recognition belongs to the parser, and a formatter without that capability must preserve the original bytes or explicitly refuse the rewrite. Existing backtick interpolation scanning is separate and must learn to skip a nested raw fence before it can admit that construct.

For a provider expression, lookahead is transactional: recognize the provider name, a complete angle argument list using existing generic parsing, and a following literal opener before committing. A failed speculative parse must not consume tokens or emit diagnostics. After an unambiguous provider opener is committed, reject malformed or unknown options and invalid provider content without retrying as a plain string. A parser must distinguish ordinary comparisons, generic calls and the explicit checked-template angle list; if existing grammar permits a truly ambiguous token sequence, report a diagnostic rather than choose based on whether a provider happens to resolve. Do not use symbol resolution to reinterpret operator syntax.

See `verification/raw-fence-format-v1.mjs` for a bounded payload-level round-trip and canonical-selection model. Its scanner oracle does not exercise a production formatter or contextual parser.

## Verification obligations

- Parser: empty argument list, nested type arguments, mixed type/named options; unknown/duplicate/nonconstant option negatives, ordinary comparisons, record/lambda pipe contexts, generic-call regressions.
- Scanner: all three quotes, no escapes in raw mode, mixed quotes, literal backslashes, multiline text, exact-count mismatches, unterminated input, limits, UTF-8 and source spans. Fenced content containing interpolation markers is literal by default.
- Formatter: parse/format/reparse AST equality and exact payload bytes; quote selection cannot introduce a new closing delimiter.
- Provider: type result, unsupported provider/dialect, malformed domain literal, separate SQL bind metadata, typed JSON schema mismatches and deterministic repeated build output.
- Backends: Java, LLVM, Wasm, .NET, Forge, Rust, JavaScript, Cranelift and HDL: each requires actual frontend compilation or explicit unsupported diagnostic and separately recorded generated-guest behavior; no host-model pass is compiler parity.

The companion bounded JS model checks only raw fence boundaries against an independent regex oracle, including incorrect-count mutation. It is not a complete lexer, parser, provider or unbounded formal proof. Existing legacy common-source #273 was migrated as atto-common-source #116; Forge #204 and Wasm #242 addressed prior quote scanning. These are complementary rather than replacements.
