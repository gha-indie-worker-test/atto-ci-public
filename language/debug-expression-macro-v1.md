# Debug expression macro v1

**Status: PROPOSED / NOT_EXECUTED.** No compiler, formatter, runtime, or guest-AOT support is certified by this document.

## Motivation and syntax

Provide Rust dbg-like expression tracing without re-evaluation or runtime reflection. Follow the merged [contextual macro invocation contract](https://github.com/atto-lang/atto-spec/pull/216), including its explicit compiler argument kinds. Canonical proposed built-in macro name: `dbg` (compile-time prelude binding, not a runtime function).

```atto
val x = 21;
val result = expand! dbg(syntax expr x * 2);
// result == 42
```

A source record on the authorized diagnostic/stderr sink resembles:

```text
[main.atto:2:14] x * 2 = 42
```

`expand! dbg()` emits a location-only record and returns Unit. One expression is the v1 minimum. Multi-expression tuples, `dbg!(...)` and omitted `syntax expr` are not new canonical syntax; any ergonomic shorthand requires a separate grammar decision. An ordinary `dbg(...)` remains an ordinary function lookup. Prelude collisions follow normal static resolution, with a statically qualified core macro binding available; no fallback from runtime lookup.

## Evaluation, types and ownership

- Evaluate the operand exactly once at its original position, with unchanged ordering, short-circuiting, error propagation, cancellation and cleanup. Emit only on normal completion; do not intercept throw/raise/panic, early return or supervisor CONTROL.
- The result has exactly the operand's type, value, identity, provenance and ownership category. No implicit copy, deep copy, move from a named noncopyable place, share, retain, allocation of a new guest value, conversion or lifetime extension. Explicit `take!` remains necessary wherever the surrounding context requires consuming a place. A borrow result cannot outlive its original loan.
- Internally materialize a hygienic temporary or preserve an existing place/loan as appropriate; inspect it using a bounded synchronous read-only compiler-approved representation; then deliver the original operand result. Never duplicate a syntax subtree or create a hidden independently owned alias.
- Validate the original operand and generated effects under normal ownership/effect/visibility/actor checks, even when diagnostic output is disabled. A macro cannot make forbidden actor state or capabilities observable.
- V1 statically admits scalar, string and bounded visible aggregate formatting for supported representations. Unsupported types/targets reject explicitly; never invoke arbitrary user `to_string`, getters, reflective field walking, host object formatting or raw memory reads. Redact opaque capabilities, secret-designated data and inaccessible fields; if safe representation cannot be proven reject. No guest reference may escape through a diagnostic queue.

## Diagnostics, profiles and AOT

- Capture invocation logical source path, 1-based line/column (Unicode code points), and original operand source span at compile time, not the generated temporary's position. Escape control characters in display text, use normalized package-relative logical paths (never absolute host paths), no source file reads at runtime. Preserve internal source provenance through nested expansion.
- Render deterministic UTF-8 records with one trailing newline, independent of locale. Use bounded formatting (proposed maximum 4096 UTF-8 bytes per record including newline; explicit truncation marker; no split code point); cap traversal depth/nodes and cycles. Formatting cannot execute user code. No timestamp, pointer address, or host-dependent identity in the default format.
- Sink admission follows the normal target diagnostic/stderr capability and effect policy. No extra file/network/console authority. Reject before emission if no statically admitted sink/profile exists; runtime denial, full/closed sink or sink failure drops the diagnostic without changing a normally evaluated operand's value, identity or error. No retry loop or unbounded wait. This best-effort diagnostic behavior is a proposed Atto-specific difference from Rust.
- Actor invocation never uses supervisor CONTROL or exposes private state outside its authorized scope. A record may be dropped but not interleave at the logical sink-record boundary. No retained borrow across a suspension, asynchronous emission owns only bounded encoded bytes. V1 requires a bounded, non-suspending sink admission path; do not implement this via hidden blocking stderr. A strict real-time/freestanding target without a compatible authorized sink rejects enabled dbg before codegen.
- Debug and release builds preserve operand execution and return semantics; default diagnostic output remains enabled in both, as with Rust. A future explicit build policy may disable emission, preserving operand evaluation, type/ownership validation and failure semantics; disabled output grants no capability. Do not strip all operand effects in release optimization.
- Lower in typed frontend/HIR to ordinary guest evaluation, statically selected diagnostic encoding and admitted sink operations, with synthetic nodes rechecked. No runtime macro interpreter, dynamic eval, reflection, JIT, runtime source lookup or hidden host fallback. No general macro hygiene exemption. The compiler-owned intrinsic may be introduced independently of generalized user-macro implementation only if it satisfies the shared expansion invariants.

## Required conformance

Cases below are test targets, **not execution receipts**. Test scalar positive guest controls first; semantic negative cases require grammar/feature positive controls to distinguish unsupported parsing from real rejection. Every backend must record exact compiler head/tree, source blob, toolchain/profile, stepful compilation, execution and stdout/stderr/diagnostic evidence.

| ID | Scenario | Required result |
| --- | --- | --- |
| DBG-01 | `expand! dbg(syntax expr 21 * 2)` | returns int 42, stderr expression/value, empty stdout |
| DBG-02 | `expand! dbg()` | location record, Unit |
| DBG-03 | operand increments a counter | one increment; original result |
| DBG-04 | two ordered operand effects | original order |
| DBG-05 | nested debug invocations | inner record before outer; one operand evaluation |
| DBG-06 | unselected conditional branch | no record or operand execution |
| DBG-07 | operand throws/raises/panics | original effect and cleanup, no success record |
| DBG-08 | Result/Option value | identical type/tag/payload; no implicit unwrap |
| DBG-09 | explicit take of move-only object | original ownership transfer, no clone |
| DBG-10 | consume named move-only place without required take | ordinary ownership rejection |
| DBG-11 | attempt to escape a borrowed result | ordinary lifetime rejection |
| DBG-12 | shadow synthetic temporary name | hygienic, original binding preserved |
| DBG-13 | inaccessible actor field | ordinary visibility rejection |
| DBG-14 | opaque/secret field | redacted or statically rejected; no secret bytes |
| DBG-15 | cyclic/large aggregate | bounded output/truncation or unsupported static rejection |
| DBG-16 | path with absolute build location | only logical package-relative path |
| DBG-17 | Unicode and control characters | deterministic escaped output, code point column |
| DBG-18 | release optimization | same guest effects and output as debug build |
| DBG-19 | explicitly disabled emission profile (if implemented) | operand still evaluated once, no output |
| DBG-20 | sink unavailable by profile | compile reject, no runnable artifact |
| DBG-21 | runtime sink closed/full/revoked | no hang, no new authority, original operand result |
| DBG-22 | two concurrent actors | complete authorized records or bounded drops; no CONTROL |
| DBG-23 | unsupported runtime representation | typed diagnostic, no host fallback |
| DBG-24 | `dbg(...)` ordinary call and `take! value` | unchanged grammar/lookup |
| DBG-25 | malformed invocation/extra argument | reject before codegen |
| DBG-26 | AOT artifact inspection + execution | no macro runtime; correct linked guest output |

First gates: Java/JVM and Graal Native Image, LLVM native; then Wasm, .NET Native AOT, Forge, Cranelift, Rust, JS and other applicable target profiles (including realtime, HDL and self-hosted Atto when applicable). Record unsupported/not-executed explicitly, never count a zero-step job or host-only reference as guest support.

Related: [Java macro M1](https://github.com/atto-lang/atto-source.java/issues/421), [Wasm macro semantics](https://github.com/atto-lang/atto-runtime.wasm/issues/69), [shared macro semantics](https://github.com/atto-lang/atto-common-source/blob/main/docs/MACRO_SEMANTICS_V1.md), [implicit argument borrowing](implicit-argument-borrow-v1.md).
