# Portable JSON diagnostic and trace parity inventory

2026-12-08 source inspection only; all nine compiler backends NOT_EXECUTED for the new profile. The tree OIDs below identify inspected main trees, not executable receipts. Search for diagnostic-format returned incomplete code-search responses, so absence of a CLI implementation is not asserted.

| Backend | Inspected main tree | Existing integration point or next audit |
| --- | --- | --- |
| java | 50018f08a03efffb39e21c2fd692b8c7c2efc3de | SourceUnitDiagnosticException has unit identity and detail; OwnershipDiagnosticCode is a mapping candidate. Paired JSON diagnostics workflow is a benchmark, not a compiler JSONL test. |
| rs | 520acbd9d17067456a1cba768f4de6531f94b63b | src/lsp_diagnostics.rs, docs/lsp-diagnostics-v1.md: documented E_UNBOUND, Unicode scalar to UTF-16 conversion. Reuse typed compiler diagnostic rather than LSP text. |
| llvm | d6294214ce76051de70b9c5381b389df0b72a152 | Locate typed frontend errors and native CLI emission; physical receipt bitvectors are not compiler JSON evidence. |
| net | 679ae2665440c3dd4521f14c149a10b8222b6670 | Locate typed diagnostics and NativeAOT emission. |
| cranelift | b2a5afe3b68fa758f1eecec1ed1c934027a29cdf | tests/diagnostic_phase.rs distinguishes parser/literal errors from checked runtime traps. |
| wasm | edb167aca51944e832d596ef64f4a50a28c77e90 | scripts/field-lifetime-diagnostics.mjs and tests/receiver-slot-diagnostic.mjs are inspection candidates, not JSONL certification. |
| js | 71e7223844163bb630a075aea33b48ce2b55a6b7 | tests/scalar-diagnostic-compat.test.mjs checks legacy unresolved identifier text and separate IR errors. |
| forge | 5f9020629f7c3e6b96b58c6b64be7f7c89df8bf2 | tests/scalar_cli_diagnostics.cmake checks code plus byte offsets, exit 2, empty stdout and preservation of stale output. |
| wasmtime | d3378b056b9ea5d40aa47293136cdf49d189e704 | Locate guest trap versus compiler rejection boundary and host adapter. |

## Proposed common first slice

1. Pin paired source bytes for a valid scalar return and an otherwise identical unresolved identifier. A backend must accept the positive before its semantic rejection is considered.
2. Map existing codes only after inspecting their typed semantics (e.g. Rust E_UNBOUND is a candidate for ATTO-E-NAME-UNRESOLVED); do not infer from text.
3. Emit strict stderr JSONL with exact source byte range and subject. Record actual process exit/signal/timeout, stdout, before/after artifacts and exact executable/source/tree identity; unsupported is not a pass.
4. Run Unicode/CRLF and duplicate/malformed controls, then map to LSP separately. Run runtime error/span/loss cases with actual actors and independent export policy checks.
5. Host oracle, abstract formal model, native compiler, guest runtime and security receipts are separate gates. No backend may be marked verified from this inventory.

## Host-only evidence

For the parser/test blobs at commit 8d10582a5446116b5e7e383ced0b8c34dcbdb161: isolated V8 execution with explicit UTF-8, Buffer and test/assert shims returned 64 pass, 0 fail, including 768 range/subject and 864 admission combinations. Not native Node CI, not authenticated process evidence. The separate abstract SMT file diagnostic-admission-v1.smt2 (Git blob be4d455ce6006c66f545d9b5c47eb1ffee61d72b) was evaluated locally with libz3 4.13.3.0: UNSAT, UNSAT, UNSAT, SAT, UNSAT, UNSAT, SAT. These are contract-level checks, not parser or runtime refinement proofs.

## Registry and recorder hardening (2026-12-08)

Both proposed repositories pin identical registry blob `357476343e5cabaef04a254c5506fa6c2077e3e4`. Compiler and runtime validators consume this single registry. Local native Node v22.16.0 executed `node --test tests/diagnostic-registry-v1.test.mjs tests/structured-json-observability-v1.test.mjs`: 28 passed, zero failed/skipped, including all 1,728 length-three histories across two boot identities. The five local input blobs were independently checked using git hash-object: registry 357476343e5cabaef04a254c5506fa6c2077e3e4; registry module 245d7612c3d76698425b4f444dc14b3468328084; registry tests 93c9e54e7c6d023b77c9237e99f35a65adde5a1f; observability module 1a8f9254d8708ebc14d6e3134e994b5afa79e148; observability tests 18e5584f4cd494eb0a9a2a3b45c61e1099f4afe3. All match committed blobs. This is focused local host execution, not full exact-head CI; compiler integration tests and actual guest emitters are not credited.

The new abstract SMT model `formal/diagnostic-recorder-bounds-v1.smt2` (blob c83d1e81d3e6dd4741312218e2ddb844d30be7b8) ran under libz3 4.13.3.0 with five UNSAT invariant violations and three SAT positive witnesses. It covers capacity induction, terminal recorder exclusion, monotonic saturating loss counts, exhaustion, and empty drain. It abstracts a serialized transition, not concurrent implementation, allocation, WCET or runtime refinement. All nine compiler backends remain NOT_EXECUTED for the new profile. No private source was mirrored to another organization.

## Paired source and Forge implementation candidate (2026-12-08)

The new `fixtures/structured-diagnostics-v1/manifest.json` declares nine backend targets and pins the valid 42 return and one-token unresolved-name variant (byte range [31,49)). Local Node v22.16.0 executed `node --test tests/structured-diagnostic-fixtures-v1.test.mjs`: 1/1 passed, no skips. Independently recomputed Git blob hashes match remote files: valid 91461e385533781a5fc596f5c6f75e963ff14a5d; unresolved e65dd35a794dad4d27f853f4231ba9f7e76b0ece; manifest 2a9f0813a7f9de8d4baa4aa101d10b2f3dc634a9; test 1a7f9e41efb3ac1e8ee854ca36968a329bcacbe2. Scope is fixture integrity, not compiler execution.

Forge [PR #972](https://github.com/atto-lang/atto-source.forge/pull/972), head ff5741b4e457c736cdf266af05189d7232881b8e, proposes typed unresolved-name JSONL for scalar check mode and a paired CTest with I/O rejection control; mapping is deliberately partial, not global compiler/runtime support. Exact-head [compiler workflow](https://github.com/atto-lang/atto-source.forge/actions/runs/48159155499) queued at inspection. No execution or parity credit. Rust/Java and other compiler emitters remain outstanding. No private source was transferred to a carrier.

## Rust and Java implementation candidates; bounded position refinement (2026-12-08)

- Rust [#1680](https://github.com/atto-lang/atto-source.rs/pull/1680) head d2188a31d3141c3260c608e6f239edd7ada4fefd: root browser compiler check-only closed scalar pilot, typed unresolved value provenance and original lexer scalar-column conversion. Exact-head actual-process tests queued, not executed. Audit public Diagnostic struct construction compatibility before promotion.
- Java [#3391](https://github.com/atto-lang/atto-source.java/pull/3391) head 11135b18458f695c6fe90c67f6bfdd6c19f5d800: dedicated check-only CLI with typed unresolved value exception and closed-source token provenance; UTF-16 column conversion. JUnit and actual compilation queued, not executed. General CLI, AST-wide source maps, NativeAOT and runtime emitters not verified.
- Forge #972 head ff5741b4e457c736cdf266af05189d7232881b8e: material compiler workflow 48159155499 queued. No backend execution credit from unrelated successful checks.

Native Node v22.16.0 executed `node --test diagnostic-coordinate-refinement-v1.test.mjs` locally: 1 test passed, 5,602 exhaustive position cases and 1,010 split-surrogate rejection checks; zero failures or skips. Local Git blob 06f7e7952b1827858b896cd0f93bd663bd899b59 matches the committed test exactly. Bounded independent coordinate model, not a proof of backend lexer refinement or actual compiler execution. All nine backend cells remain NOT_EXECUTED for portable diagnostic qualification. No cross-org source transfer.
