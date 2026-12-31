# Semantic intelligence protocol: one compiler-owned model for editors, tools and agents v1

Status: **PROPOSED / NOT EXECUTED** (2026-12-25). Extends [portable compiler diagnostics](../language/compiler-diagnostics-v1.md), [structured compiler diagnostics](../language/structured-compiler-diagnostics-v1.md), [tooling identity](atto-tooling-identity-v1.md) and the [AttoIndex release contract](atto-index-release-v1.md). It adds no grammar. Inspired by TJ DeVries, *Zero to Squiggle with the Language Server Protocol* (SquiggleConf): LSP transport is small; the hard part is fast, correct semantics. Atto's answer is that **editors, the CLI, AttoIndex, MCP tools and coding agents all consume the same compiler-produced facts**.

## 1. Ownership (no new repositories)

| Responsibility | Owner |
|---|---|
| LSP server (JSON-RPC framing, lifecycle, document sync, publishDiagnostics, watcher) | `atto-cli` (`atto lsp --stdio`, existing `oreslang-lsp` crate) |
| Stand-alone `atto-lsp` launcher | `atto-lsp.rs` (forwards to `atto lsp --stdio`; no protocol logic) |
| Semantic facts: types, ownership, effects, actor topology, obligations | Each `atto-source.*` compiler, through the provider interface in section 3 |
| Persistent index, cross-file queries, incremental invalidation | `atto-index.rs` |
| Read-only agent access over MCP | `atto-tooling-mcp.rs` |
| Syntax-only highlighting and folding | `tree-sitter-atto`, `editors/` TextMate fallback |
| Editor extensions | `atto-vscode`, `atto-sublime` |
| Cross-compiler qualification | `atto-platform-conformance` |

The LSP server **must not** reimplement parsing, type checking, ownership or effect analysis. If the editor and the compiler disagree about whether a program is valid, that is a conformance failure.

## 2. Diagnostic identity is the contract

Every squiggle is a projection of one semantic diagnostic from compiler-diagnostics v1: registered `ATTO-E-*` code, severity, phase, primary subject and span. The LSP `Diagnostic.code` field carries the registered code; `Diagnostic.data` carries the structured v2 detail (`expected`, `actual`, `rule`) only when the producer supplied it. Message text may change; codes may not.

Additional code families proposed for registration (candidates; registry review required):

| Family | Examples | Phase |
|---|---|---|
| `ATTO-E-BORROW-*` | conflicting reader/writer, loan crosses suspension | ownership |
| `ATTO-E-ACTOR-*` | message type not in protocol, non-`Serializable` payload to remote ref | actor |
| `ATTO-E-ISOLATION-*` | TenantVM boundary violation | isolation |
| `ATTO-E-INVOCATION-*` | callback invocation cardinality violated | contract |
| `ATTO-E-DURABLE-*` | non-serializable field in persistent `state {}` | persistence |
| `ATTO-E-BACKEND-*` | construct unsupported on the selected backend/profile | capability |
| `ATTO-W-PROOF-*` | proof obligation inconclusive or pending | verification |

A backend-unsupported diagnostic is never shown as an ownership or type error, and vice versa.

## 3. Compiler semantic provider interface

Each compiler that wants editor support exposes a **semantic provider**: a non-guest host mode of its ordinary compilation path (like `attoc --diagnostics-v2`), never a second parser.

```text
SemanticProvider
    analyze(unit, source_bytes, version)          -> AnalysisSnapshot
    diagnostics(snapshot)                          -> [Diagnostic]          // compiler-diagnostics v1/v2
    symbol_at(snapshot, position)                  -> SymbolFact?
    definition(snapshot, symbol)                   -> [Location]
    references(snapshot, symbol)                   -> [Location]
    hover(snapshot, position)                      -> HoverFact?
    completion(snapshot, position)                 -> [CompletionFact]
    ownership_at(snapshot, position)               -> OwnershipFact?
    effects_of(snapshot, callable)                 -> EffectFact
    actor_topology(snapshot)                       -> TopologyFact
    obligations(snapshot, scope)                   -> [ObligationFact]
```

Each snapshot binds the tooling-identity envelope: unit, source digest, compiler, version, git SHA, backend, target. Facts carry semantic identities (tooling identity v1), never line numbers alone. A provider may return `UNSUPPORTED` for any method; the server shows nothing rather than guessing.

Partially written and syntactically invalid buffers are the normal case. Providers must recover: a parse error in one declaration must not erase facts for unaffected declarations.

## 4. Feature ladder

| Stage | Features | Exit criterion |
|---|---|---|
| L0 (exists) | didOpen/didChange/didSave/didClose, watched files, publishDiagnostics | Existing atto-cli tests |
| L1 | Diagnostics from at least two independent compilers with identical codes on the shared fixture set | Cross-compiler diagnostic parity cases pass |
| L2 | Hover (type, ownership state), go-to-definition, references, document symbols | Positive and negative fixtures per compiler |
| L3 | Completion, signature help, safe rename (semantic identity based), code actions limited to compiler-supplied fixes | Rename never changes a different identity; fixes recheck clean |
| L4 | Atto extensions (section 5), inlay hints for moves/borrows/effects | Extension schema validated; consumer tests |
| L5 | Asynchronous verification panel, backend parity view, deployment impact | Assurance states rendered exactly as produced |

## 5. Atto protocol extensions

Namespaced requests under `atto/`. All are read-only and side-effect free.

| Method | Returns |
|---|---|
| `atto/ownershipGraph` | Owners, loans, moves and drop points for a callable |
| `atto/effectGraph` | Declared and inferred effects, suspension points |
| `atto/actorTopology` | Actor and supervisor declarations, message protocols, spawn edges |
| `atto/messageProtocol` | Admissible message types and session states for an actor |
| `atto/proofObligations` | Obligations with assurance state |
| `atto/explainDiagnostic` | Registered long-form explanation for a code |
| `atto/backendParity` | Which backends/profiles accept, reject or do not support a construct |
| `atto/dependencyGraph` | Semantic dependents invalidated by a change |
| `atto/invocationContract` | Declared callback cardinality and observed call sites |

### Ownership hover (illustrative)

```atto
define actor Ledger as
  record(Entry entry) -> void ::
    val snapshot = copy!! entry
    self.append(take! entry)
    self.audit(snapshot)
  end
end
```

Hovering `entry` after `take!` reports: moved at line 4, owner now `Ledger.append`, further use is `ATTO-E-OWNERSHIP-MOVED`. Hovering `snapshot` reports an independent deep clone (`copy!!`), its own owner, reclaimed at the end of `record` unless moved. Writing `copy! entry` instead would be rejected unless `Entry` is proven `Copy`, and the hover says so. The hover text is derived from `OwnershipFact`, not from the editor.

## 6. Assurance states are never upgraded

The verification view shows exactly the state the producer reported: `PASSED`, `FAILED`, `UNSUPPORTED`, `NOT_EXECUTED`, and for obligations `PROVEN`, `CHECKED` (runtime check), `TESTED`, `ASSUMED`, `INCONCLUSIVE`, `PENDING`. A cached result is shown only when its envelope matches the current snapshot exactly. "Compiles" is never displayed as "verified".

## 7. Agents consume the same facts

`atto-tooling-mcp.rs` exposes the section 3 and 5 queries as read-only MCP tools against the same index and snapshots. An agent can read diagnostics, ownership and obligations; it cannot mark anything verified, waive a diagnostic, skip tests or merge. Every tool result keeps `can_apply_fixes`, `can_skip_tests` and `merge_eligible` false, matching structured diagnostics v1. Proposed edits must go back through the compiler (candidate repair recheck v1) before any claim of improvement.

## 8. Incrementality and latency

Analysis is keyed by semantic dependency, not by file: editing a private method body invalidates that body and its optimization dependents; editing a public signature invalidates dependents. Long work (verification, whole-workspace references) is cancellable and runs off the request path. Initial targets for a warm cache on a small project, to be **measured, not assumed**: hover 10 ms, definition 20 ms, syntax diagnostics 30 ms, completion 50 ms, local semantic diagnostics 100 ms.

A later stage may host the server's workers as supervised Atto actors (document, analysis, index, verification) so a crashing verification worker never takes down the session. That is a dogfooding goal, not a prerequisite.

## 9. Invariants

| ID | Invariant |
|---|---|
| SIP-I1 | Editor diagnostics equal compiler diagnostics (code, severity, span) for the same snapshot |
| SIP-I2 | Diagnostic codes are stable across message text changes and across compilers for shared semantics |
| SIP-I3 | Unsupported provider methods yield no result, never a guess |
| SIP-I4 | Stale facts are never shown for a newer document version |
| SIP-I5 | Rename edits only occurrences of one semantic identity |
| SIP-I6 | Assurance states are displayed exactly as produced; no upgrade |
| SIP-I7 | Agent-facing tools are read-only and cannot authorize edits, test skips or merges |
| SIP-I8 | A syntax error in one declaration does not suppress facts for unaffected declarations |

Conformance targets: [`../conformance/semantic-intelligence-protocol-v1.json`](../conformance/semantic-intelligence-protocol-v1.json).

## 10. Out of scope

A new language server separate from atto-cli; new repositories for LSP protocol schemas, MCP or DAP; editor-side type checking; automatic application of fixes; claims of current latency.
