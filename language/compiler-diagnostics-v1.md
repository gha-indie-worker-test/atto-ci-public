# Portable compiler diagnostics v1

Status: proposed normative release target; implementation and guest evidence are independently gated. This contract covers compiler/CLI diagnostics, not typed guest runtime errors or actor crash envelopes (see the separate crash-diagnostics proposal). Existing legacy diagnostic codes remain supported until mapped and qualified; this document does not silently renumber them.

## 1. Two views, one semantic diagnostic

Every Tier-1 compiler should derive its human text, editor/LSP and machine-readable output from the same semantic diagnostic. The portable identity is the registered code, severity, phase, primary subject and source span, not an English sentence, backend exception, or host stack trace. Text may improve or be localized without changing the identity.

Proposed stable identifiers:

| Code | Phase | Meaning |
| --- | --- | --- |
| ATTO-E-SYNTAX-UNEXPECTED | parse | Unexpected token in source |
| ATTO-E-NAME-UNRESOLVED | resolve | Name could not be resolved |
| ATTO-E-TYPE-MISMATCH | type | Actual type is incompatible with required type |
| ATTO-E-OWNERSHIP-MOVED | ownership | Use after move |
| ATTO-E-LIFETIME-ESCAPE | lifetime | Borrow escapes its permitted lifetime |
| ATTO-E-EFFECT-UNDECLARED | effect | Required effect is not declared/allowed |
| ATTO-E-CAPABILITY-UNSUPPORTED | capability | Requested backend feature is unsupported |
| ATTO-E-INTERNAL | internal | Compiler invariant failure (not a valid source rejection) |
| ATTO-E-IO | io | Host/input/output failure (not a valid source rejection) |

These names are candidate assignments; preserve mappings from previously published codes. Never reuse a retired ID with different semantics. Registry changes need spec review, fixture updates, and a migration note. Backend-specific codes may supplement but not replace portable codes for supported semantics. A capability failure is not proof of an ownership/type/etc rejection.

## 2. Machine profile

Proposed CLI: `attoc --diagnostic-format=jsonl`. Emit UTF-8 JSON Lines to stderr, one complete object per line, no banners, ANSI, stack traces or source echoes as separate records. stdout is not a diagnostic evidence channel. No duplicate keys (including escaped aliases); reject unknown schema versions, unknown fields in the strict v1 subset and malformed/truncated output. Strict profile requires LF framing without BOM or CRLF, nesting depth at most 16, valid Unicode scalar strings and canonical nonnegative safe-integer JSON numbers (no exponent, fractional or rounded aliases). JSON property order is not significant. v1 fields:

- schemaVersion: integer 1.
- code: stable registered identifier; severity: error, warning, note, or help; phase: registry phase.
- message: nonempty human summary, at most 4096 UTF-8 bytes. For portable source errors, explicitly identify the problem and relevant subject. Never require exact localized wording for cross-backend tests.
- subject: case-sensitive source identifier for the unresolved-name case; null where no single identifier applies. A note or secondary subject cannot replace it.
- primary: null only for diagnostics without a source location (internal, io, capability); otherwise {file,startByte,endByte}. file is a normalized workspace-relative slash-separated logical source ID, never an absolute host path or dot/dot-dot segment. Offsets are zero-based UTF-8 byte offsets, half-open, bounded by exact source bytes, and at Unicode scalar boundaries. Empty ranges may mark insertion points. For unresolved names the primary span covers the exact subject bytes. Newlines and CRLF are not normalized before measuring.
- related: array (max 32) of {span,message}; spans use the same coordinate contract and identify their own source IDs. Use for declaration, borrow origin, move site or conflicting effect.
- fixes: array (max 16) of {title,applicability,edits}; applicability is machine-applicable or maybe-incorrect. An edit is {span,replacement}. Within one fix, edits must not overlap or share an insertion point; offsets refer to the original source snapshot. A machine-applicable fix must preserve intended semantics under its stated preconditions; otherwise offer a suggestion. Revalidate source version and edits before applying.

Bound each JSONL record to 64 KiB and each invocation to 1 MiB diagnostic bytes and 256 records. On exceeding a bound, mark diagnostic evidence incomplete and fail closed; do not emit a misleading passing receipt. Do not log secrets, full environment variables, or absolute build paths; render untrusted source text as data and escape terminal control characters. Never silently drop the primary cause. Internal debug details are opt-in and not portable diagnostics.

Example (source fragment `missing`, logical file `main.atto`):

```json
{"schemaVersion":1,"code":"ATTO-E-NAME-UNRESOLVED","severity":"error","phase":"resolve","message":"Cannot resolve name 'missing'.","subject":"missing","primary":{"file":"main.atto","startByte":0,"endByte":7},"related":[],"fixes":[]}
```

## 3. Human presentation

Default text should contain severity and code, short explanation, source location and a marked primary span. Include expected versus actual type for mismatches; origin and conflict for borrowing/lifetime errors; candidate signatures for overload errors; help or a safe fix where available. Avoid cascades caused only by a previous parse/type error. Use deterministic ordering by logical file, primary start byte, severity and code when independent diagnostics are emitted; preserve causal note associations in related. Color is optional, with a no-color mode. Display one-based lines and columns; LSP converts UTF-8 byte ranges to its negotiated position encoding. Never treat rendered display columns as canonical byte offsets.

Example:
```text
error[ATTO-E-NAME-UNRESOLVED]: Cannot resolve name 'missing'.
  --> main.atto:1:1
   |
 1 | missing
   | ^^^^^^^ not declared in this scope
   = help: check the spelling or import the declaration
```

## 4. Exit and conformance semantics

Successful compilation exits zero and has no error-severity record. A source rejection exits nonzero with the expected portable error and no newly published successful artifact. A crash, timeout, signal, spawn error, infrastructure failure, malformed diagnostics, unsupported feature, or missing expected diagnostic never qualifies as that source rejection. A warning, source echo, note, substring, incorrect case, wrong span, wrong phase, or different primary error cannot substitute. For isolated single-error fixtures require exactly one primary error; allow validated warnings/notes. Compile paired valid/invalid source fixtures with the same compiler configuration and pin source bytes, exact compiler SHA, executable identity, command, diagnostic profile, exit status and artifact checks. An unexecuted backend is NOT_EXECUTED, not a pass.

Legacy text adapters are separate compatibility evidence. Do not claim portable JSONL support from regex matching. The first conformance milestone is the unresolved-name semantic projection (code/phase/severity/subject/span, bounded records, process and artifact evidence). The strict raw-wire parser is a host gate, not proof of emitter support. Registry validation across all codes, edit validation, LSP mapping, and guest execution remain separate gates.

Target profiles: Java, Rust, LLVM, .NET, Cranelift, Wasm, JS, Forge and Wasmtime; evaluate each independently. Browser/LSP adapters must preserve the same semantic projection when applicable.

## Shared machine-readable diagnostic registry

The proposed [diagnostic registry v1](../contracts/diagnostic-registry-v1.json) is the canonical code/domain/phase/source-rejection mapping for these companion contracts. The conformance repository pins identical registry bytes (Git blob `357476343e5cabaef04a254c5506fa6c2077e3e4`). A code's domain and phase cannot be inferred from localized text. Registry changes must update the pin and compatibility mappings together; a runtime, capability, internal or I/O failure never qualifies as a source rejection. The registry is a proposed contract, not evidence of implemented backend support.
