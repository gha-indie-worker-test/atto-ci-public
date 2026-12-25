# Canonical checked arithmetic, division, operators and trap in /play

**Status: draft proposal only.** This is the website's release-admission map, not evidence that the pinned public browser compiler, every Atto backend, or NativeAOT can execute the current language rules.

## Required normative contract

- Canonical `.atto` portable `int` arithmetic is signed 64-bit, checked on every intermediate `+`, `-`, `*`, unary `-` (see [spec #144](https://github.com/atto-lang/atto-spec/pull/144) and [owner decisions #151](https://github.com/atto-lang/atto-spec/pull/151)).
- The current [cross-backend reconciliation](https://github.com/atto-lang/atto-spec/blob/main/language/cross-backend-semantics-reconciliation-v1.md) (reviewed blob `58c753714666e78814c927bf6de73c5f8d2f0a82`) supersedes the earlier #151 floating integer-operand rule: `int / int` yields a signed integer truncated toward zero. Explicit floating operands select IEEE division. Zero division and MIN/-1 overflow are distinct ordinary guest errors; profiles without both typed error paths must reject unproved inputs before emission.
- Statement-leading `^ expression;` is return; integer `a ^^ b` is bitwise XOR; Boolean XOR uses `Xor(bool,bool)`. There is no infix single `^` (see [spec #143](https://github.com/atto-lang/atto-spec/pull/143)).
- Triple-angle `<<<` and `>>>`, plus `ashr`, are i64 shifts with **checked** count 0..63. Double-angle `<<`/`>>` are typed I/O, not shifts.
- Canonical `trap expression` yields `Result`, catches only ordinary escaping throws, and does not catch panic, raise, cancellation or host-fatal errors. Under the December 3 v2 amendment it normalizes one nominal Option success layer and joins error types losslessly; existing Result values do not gain an extra Result layer. The published playable `trap.atto` is a **legacy pinned Option-based ABI demonstration** only. The separate `trap-result.atto` remains the canonical syntax-only preview until the browser compiler is actually rebuilt and reviewed.

## Source owners and nonduplicative implementation work

| Path | Current review candidate | What is NOT yet proven |
| --- | --- | --- |
| `atto-source.rs` (also compiler used by public /play) | [#411](https://github.com/atto-lang/atto-source.rs/pull/411) canonical `^/^^` and [#439](https://github.com/atto-lang/atto-source.rs/pull/439) checked i64 | Browser/native exact-head build, wasm32 compiler execution, checked shifts; obsolete [#334](https://github.com/atto-lang/atto-source.rs/pull/334) operator/masking behavior must not return |
| `atto-source.java` | [#66](https://github.com/atto-lang/atto-source.java/pull/66) historical checked arithmetic and floating-division guest tests (superseded numeric rule) | Current Graal guest and import-graph proof |
| `atto-source.net` | [#191](https://github.com/atto-lang/atto-source.net/pull/191) historical direct CIL floating result (superseded numeric rule); [#117](https://github.com/atto-lang/atto-source.net/pull/117) C#-lowered compiled Result preview | Exact CoreCLR and NativeAOT guest runs; production direct CIL Result lowering |
| `atto-source.llvm` | [#49](https://github.com/atto-lang/atto-source.llvm/pull/49) canonical caret/XOR | Current main integration and actual native guest artifacts |
| `atto-source.js` | [#46](https://github.com/atto-lang/atto-source.js/pull/46) caret/XOR and [#69](https://github.com/atto-lang/atto-source.js/pull/69) checked i64 | Non-overlapping combined transpiler test runs and shift-count admission |
| `atto-source.forge` | [#102](https://github.com/atto-lang/atto-source.forge/pull/102) caret/XOR and [#107](https://github.com/atto-lang/atto-source.forge/pull/107) arithmetic boundary | Full native compiler parity and exact-head execution |
| `atto-source.cranelift` | [#39](https://github.com/atto-lang/atto-source.cranelift/pull/39) scalar XOR and [#74](https://github.com/atto-lang/atto-source.cranelift/pull/74) i64 guest corpus | Operator supersession/integration and real JIT guest receipts |
| `atto-runtime.wasm` | [#51](https://github.com/atto-lang/atto-runtime.wasm/pull/51) Result/trap gate | The actual browser source-to-Wasm compiler lives in `atto-source.rs`; this is **not** a second independent frontend |
| `atto-source.hdl` | Hardware-target subset | `float` and general exception/actor semantics may be explicitly unsupported; fail closed instead of inventing synthesizable behavior |
| `atto-source.atto` and `atto-source.realtime` | Bootstrap-only repositories | No working self-hosted or real-time compiler to certify |

Shared execution/evidence owners: [atto-platform-conformance #235](https://github.com/atto-lang/atto-platform-conformance/pull/235) checked i64, [#236](https://github.com/atto-lang/atto-platform-conformance/pull/236) all-backend evidence index, [#68](https://github.com/atto-lang/atto-platform-conformance/pull/68) canonical trap-to-Result. The competing legacy [conformance #520](https://github.com/atto-lang/atto-platform-conformance/pull/520) `Option<Result>` trap ABI must be reconciled rather than accepted as canonical.

## /play admission rules

The public vendor receipt `play/public/atto_compiler.receipt.json` pins the shipped **Rust-authored Wasm compiler**, not the latest unmerged Rust source. An example is only classified `exec` if the exact pinned binary compiles the exact checked-in source and its actual guest Wasm output matches the oracle. All new canonical contract examples remain `preview-only` (syntax + expected target semantics) until a reviewed rebuild, source/tree/artifact SHA validation, native/wasm32 compiler parity and actual browser guest test evidence.

The canonical regression test requires real guest integer quotient results (including signs, signed minimum and values beyond binary64 precision), and rejects obsolete infix caret, Boolean double caret and invalid shift counts. The pinned profile has no qualified typed division error channel: literal zero, MIN/-1 and unproved divisor cases must reject without an artifact. Do not publish a compiler that silently wraps, returns a value on an unsafe division, or mistakes an ordinary error for a terminal trap. A later typed-error-capable profile needs independent guest error-identity tests.

**Approval and CI:** Source-organization Actions jobs have often failed before steps. An unexecuted job is `NOT_EXECUTED`. Cross-org private-source transfer requires the exact reviewed allowlist; do not reuse stale carrier URLs as authorization. All linked implementation PRs remain distinct and unmerged pending their own exact-head compiler and guest runs.

## Standalone named calls, not package linking

The existing function-pipeline preview remains byte-identical to preserve historical receipts. The new independent guest tests exercise direct and nested named calls, eager evaluation and checked overflow using fresh inline sources. No new execution receipt is claimed until exact-head CI runs. The compiler binary and receipt pins remain unchanged.

The canonical admission tests are intentional release gates; safe signed integer quotient must execute with the specified integer result, and unqualified unsafe division must fail closed. The actual pinned compiler may fail these gates until replaced. Do not promote the syntax-only example or change historical evidence to match unexecuted sources.

Historical linked PR references above are research leads, not a current status inventory.
