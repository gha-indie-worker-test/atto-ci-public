# Unicode text and identifier profile v1 — candidate

Status: TARGET, not ratified or implemented. Extends the merged Greek/Han minimum (spec chapter 16 and S-22), collection slicing candidate, and parent Zorde string-refinement candidate. No replacement string ABI, grammar change or guest execution is asserted.

## Versioned data and lexical identity

Propose Unicode 17.0.0 as a stable initial pin, not a claim that it is the latest. Use the same generated, hash-pinned UCD tables on every backend. See https://www.unicode.org/versions/Unicode17.0.0/ and https://www.unicode.org/reports/tr31/tr31-43.html; compare https://doc.rust-lang.org/reference/identifiers.html.

Ordinary identifier grammar: (XID_Start or underscore), followed by zero or more XID_Continue scalars. Preserve existing standalone underscore/wildcard and reserved-word rules. Decode strict UTF-8 before lexing, preserve raw spelling and source byte spans, normalize identifier identity to NFC before binding, duplicate detection, namespace resolution, symbol mangling and macro hygiene. Check lexical admission both before and after normalization; retain the existing source-control restrictions. No case folding, NFKC folding or automatic transliteration. Do not normalize literal text, comments, paths, arbitrary map keys, or quoted Symbol values. Exact identity must remain case-sensitive. Preserve Greek/Han minimum including U+3007 and supplementary Han. Bidi source policy remains separate; reject disallowed controls under the existing lexical contract. Confusable warnings are proposed as diagnostics, not identity aliases. No silent migration: audit existing names, collisions, exported ABI, macros and caches; enable this profile explicitly until migration is approved. Unicode profile and table digest participate in compiler/build/cache identities.

## Text and scalar invariants

A Unicode scalar is in 0..10FFFF excluding D800..DFFF. Proposed char value uses one 32-bit scalar; byte is unsigned 8-bit. Reject invalid scalar construction; do not reinterpret a byte or UTF-16 unit as a char. Existing single-quoted string grammar is unchanged until a separately reviewed character-literal syntax is agreed. String values are valid Unicode scalar sequences; UTF-8 is the canonical interchange representation; no host UTF-16 leakage. Preserve embedded NUL and BOM as string data. Do not replace malformed bytes silently; strict fallible conversion from bytes and FFI, or explicitly named lossy conversion with separate policy. Do not normalize ordinary strings implicitly. Equality/hashing use exact scalar sequence; keep existing value/identity distinction. No ABI/physical storage change without independent qualification.

Proposed logical APIs (names subject to review): byte_length, scalar_length, grapheme_length, bytes, chars, graphemes, byte_at, char_at, grapheme_at, from_utf8, normalize_nfc/nfd/nfkc/nfkd, case_fold. Existing refinement length means scalar count, not bytes or graphemes; do not change existing length or slice semantics silently. Scalar/cluster indexed access may be linear, byte indexing constant-time for contiguous UTF-8. Checked byte slices must start/end at UTF-8 boundaries and remain valid; scalar/grapheme indexing counts units explicitly and obeys existing signed-index policy when applicable. Out-of-range and invalid boundaries reject, never clamp or split an encoding. Borrowed views preserve owner provenance and lifetime; no dangling view or mutable-alias invalidation.

## Allocation and deterministic processing

Reuse common-source freestanding Unicode scanner (PR #208) and strict artifact admission work (platform-conformance #791) rather than duplicating decoders. Core: strict validation, borrowed iteration, scalar count, boundary checks and generated scalar classification; no allocator, scheduler, reflection or host libraries. Grapheme iteration uses pinned UAX #29 extended grapheme rules with bounded state and borrowed slices. Normalization uses UAX #15; full case mapping/folding uses pinned UCD data. Normalization can require unbounded combining-sequence buffering: provide caller scratch/output with explicit insufficient-capacity result; no hidden allocation or silent stream-safe transformation. Owned outputs belong in alloc; locale-dependent collation belongs in std/i18n. All counts and size arithmetic are checked. Failure must not publish a partially validated string or refined value.

## Qualification

- Exhaustively roundtrip every scalar (1,112,064); check excluded surrogates and out-of-range construction.
- Strict UTF-8: all 1/2-byte inputs, representative 3/4-byte boundary and truncated/overlong/out-of-range cases; embedded NUL and BOM preservation.
- Independently compare generated identifier property sets with pinned DerivedCoreProperties; include combining continuation, kana, Hangul, Arabic, Devanagari, Cyrillic, Greek/Han, emoji rejection and reserved words. Check NFC-equivalent binding and duplicate declarations, case-distinct names, compatibility lookalikes and raw diagnostic spans.
- Run pinned NormalizationTest.txt, GraphemeBreakTest.txt, and CaseFolding.txt-derived tests; distinguish scalar, byte and grapheme counts. Assert exact bytes and boundaries, not merely displayed text.
- Exercise actual compiled guest execution and negative diagnostics on Java, Rust, LLVM, Forge, Wasm, .NET, Cranelift and JS. Record each profile separately; source/host-only tests are not guest or no-GC evidence. Verify borrow escape/refusal, allocation counters, native AOT and exact tree SHA. No runner/no steps = NOT_EXECUTED.
- Preserve old identifiers and ABI under the legacy profile until explicit migration; add cache/profile mismatch tests and formatter/LSP/indexer round-trip checks.

See accompanying host smoke vectors for fixed examples; they are not the complete UCD suite.
