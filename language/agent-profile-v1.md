# Atto Agent Profile v1

**Owner-directed target, 2026-12-02.** This contract is not a claim of compiler, formatter, or backend implementation. It complements the AttoIndex release acceptance work (atto-spec#400); it does not redefine core language semantics.

## Configuration

The workspace opts into the versioned profile. This TOML table is the strict profile preset; the enclosing project-manifest location and CLI selection are separate integration work. All ten switches are required and true for strict-profile qualification. Unknown keys, duplicate keys, and non-boolean values must be rejected; an explicit false is a customized configuration, not strict-profile qualification. Turning a switch off never relaxes existing language safety.

```toml
[agent]
canonical_imports = true
canonical_names = true
explicit_public_types = true
exhaustive_matches = true
checked_arithmetic = true
strict_ownership = true
explicit_effects = true
structured_diagnostics = true
require_test_evidence = true
semantic_editing = true
```

The [machine-readable registry](../contracts/agent-profile-v1.json) defines rule ownership and discovery routes. AttoIndex is the read-only semantic discovery and evidence aggregation boundary, not a replacement compiler, formatter, proof checker or execution authority.

## Rules and integration

| Key | Authority | Required behavior |
| --- | --- | --- |
| `canonical_imports` | formatter/linter | Canonical package-resolved aliases; collision-safe renames only; no guessed import path. |
| `canonical_names` | formatter/linter | snake_case callable names and vocabulary registry; domain names remain meaningful; named public parameters are source API. |
| `explicit_public_types` | compiler | Concrete public signature types; no public inference placeholder under strict profile; constructor/lambda rules unchanged. |
| `exhaustive_matches` | compiler | Compiler proves required coverage of admitted pattern domains; no synthetic catch-all or silent fallback. |
| `checked_arithmetic` | compiler | Admitted checked arithmetic semantics; no implicit wrapping or unchecked lowering. |
| `strict_ownership` | compiler | Check moves, loans, sharing and suspension against canonical ownership rules; no profile escape. |
| `explicit_effects` | compiler | Public effect contract explicit; checked effects cannot exceed declaration; unknown does not mean pure. |
| `structured_diagnostics` | compiler | Versioned diagnostic code, severity, source span when known, expected/actual and applicability for fixes; no fabricated position. |
| `require_test_evidence` | qualification | Material tests executed on exact candidate, target and compiler; passing assertions distinguished from coverage and skipped runs. |
| `semantic_editing` | editor/compiler | Resolved symbol identity, expected source hashes, checked atomic edits and recheck; read-only index is not an edit executor. |

Canonical names and imports require a versioned vocabulary/package registry; avoid enforcing arbitrary local names or silently rewriting public parameter labels. Preserve resolved bindings and named-argument evaluation order. Typed Result/Option and existing error/actor failure contracts remain authoritative. No new keywords or dispatch rules are introduced by this profile.

### Overloads and aliases

Follow [existing static overload rules](../spec/27-aot-overloads-nested-and-binary-patterns.md): arity first, permitted nominal enum distinctions only; aliases cannot enlarge the candidate set or bypass visibility, ownership or effect checking. The separately proposed `@overloads` and `alias` syntax requires grammar adoption and compiler parity before becoming a profile gate. Once admitted, index the family, unambiguous canonical callable identity, parameter labels/types, result/effects, and optional explicit alias with the same semantic target, not a wrapper. Existing facts-v1 build-scoped suffixes do not establish stable cross-backend overload IDs. Never infer identity from spelling or arity alone.

## AttoIndex consumer contract

[atto-index.rs](https://github.com/atto-lang/atto-index.rs) exposes the versioned catalog through a read-only CLI/MCP discovery endpoint. Existing typed tools listed in the registry provide supporting context only, not compliance evidence. Missing facts, partial coverage, unsupported backends, stale manifests, or missing diagnostics/receipts are UNKNOWN/NOT_VERIFIED. Keep static, observed, and independently proven evidence distinct. Never claim PASS from a requested switch, a successful index query, source text scanning, zero-step CI, or a matching coverage manifest alone.

Future compliance reports must bind rule, profile revision, exact workspace/source digest, compiler/backend/version/commit/config, checked scope, index snapshot, and evidence references. Test evidence binds exact candidate and executed assertions; partial or unexecuted tests do not qualify. Edits must be a separate opt-in capability: produce a read-only plan with resolved identities, expected source hashes and affected references, validate collisions/visibility/ownership/effects and named labels, apply atomically against unchanged bytes, recompile and retest, otherwise abort. No arbitrary SQL, shell, source mutation or remote execution via discovery.

## Acceptance gates

1. Catalog parity between spec and index: all ten exact keys and defaults, byte-identical versioned registry; no silent unknown rule.
2. CLI/MCP discovery reports TARGET and no verified compliance by default, accepts no arbitrary input or execution.
3. Compiler/formatter adapters: positive and negative fixtures for each rule, including unresolved imports, alias collisions, public infer, non-exhaustive patterns, overflow, move-after-take, unreported effects, malformed diagnostics, stale/skipped receipts and stale semantic-edit plans.
4. Run same admitted fixtures across each supported backend with exact-head receipts; unsupported is NOT_VERIFIED, not PASS. Index-on/off guest artifact independence and zero added guest runtime/GC remain required.

No production qualification until these integration gates execute. Catalog discovery itself is host-only.

### Structured compiler diagnostics transport

See [structured compiler diagnostics v1](structured-compiler-diagnostics-v1.md). Rejected source uses a separate diagnostic receipt lane; accepted-only index snapshots must not erase rejected compiler results. No diagnostics-to-rule attribution without a compiler-owned mapping.
