# Distributed architecture declarations and dependency-aware deployment v1

Status: owner-approved declaration names; body grammar and semantic elaboration below are a proposal, not a claim of parser support. Extends [Theater](atto-theater-v1.md), [workspace planning](theater-workspace-deployment-v1.md), [actor upgrades](actor-deployment-api-v1.md), atto-language-specs.md#2 and existing formal graph work atto-spec#709. The runtime remains the authority for actual actor admission, leases and retirement.

## Contextual declaration heads

The four owner-approved forms are `define architecture`, `define arch`, `define deployment`, and `define topic`. Treat the new head words as contextual in declaration position; do not reserve existing ordinary variable/member names globally. `arch` is exactly an alias for `architecture`; one AST kind, one semantic identity, identical diagnostic rules. The formatter's proposed canonical spelling is `architecture`. Existing visibility/module rules apply. Source identifiers follow chapter 16, including Unicode; ASCII artifact IDs in the experimental IR are external canonical IDs, not a new source identifier restriction. A stable identity mapping must be specified before production extraction.

## Minimal proposed grammar slice

This is a constrained first slice, not all planned placement/transport or policy grammar. The names below resolve through existing package/module/type rules; statements end with semicolons.

```ebnf
architecture_decl = "define" ("architecture" | "arch") identifier "as"
                    { architecture_item } "end" ;
architecture_item = "component" identifier ":" qualified_type ";" |
                    "dependency" identifier "->" identifier ":" edge_kind ";" |
                    "require" identifier "reaches" identifier ";" |
                    "forbid" identifier "reaches" identifier ";" |
                    "require" identifier "reaches" identifier "only_through" identifier ";" ;
edge_kind = "build" | "communication" | "startup" ;
topic_decl = "define" "topic" identifier "as" "payload" ":" type ";" "end" ;
deployment_decl = "define" "deployment" identifier "as"
                  "architecture" ":" qualified_name ";" "end" ;
```

Visibility and declaration placement follow existing rules rather than introducing alternate global syntax. Body words are contextual. A component refers to an actual actor/application deployment unit; a name alone does not instantiate an actor. Topic payload refers to a typed contract, not a live subscription or broker. A deployment refers to the architecture; more detailed placement, transport and resource fields require subsequent proposals. No hidden suspension or error handling is introduced. No source declaration grants deployment capability.

```atto
define arch Commerce as
    component Gateway: GatewayActor;
    component Orders: OrdersActor;
    component Ledger: LedgerActor;

    dependency Gateway -> Orders: communication;
    dependency Orders -> Ledger: communication;

    require Gateway reaches Ledger only_through Orders;
end

define topic OrderSubmitted as
    payload: Order;
end

define deployment Production as
    architecture: Commerce;
end
```

Examples are candidate source, not executed fixtures.

## Extraction and verification

Resolve component and topic types; reject duplicate names, unresolved endpoints, invalid edge kinds, ambiguous bindings and invalid claim endpoints. Build/startup edges point from consumer to prerequisite, communication from sender to receiver. Build/startup cycles reject in this slice, ordinary DATA communication cycles do not. Declared edges cannot conceal compiler-inferred edges. Unsupported dynamic/foreign routes require a conservative summary or incomplete extraction status; incomplete metadata cannot certify isolation or no-op deployment. Only-through requires a path and no path after deleting the intermediary; it is not proof of the intermediary's authorization implementation. No raw borrow, local pointer or process authority crosses an unqualified remote boundary.

The canonical Architecture IR candidates, independent graph verifiers, protocol compatibility oracle, and SMT proof models are maintained in-repo (folded from archived `atto-lang/atto-arch`, `atto-lang/atto-arch-verifier`, `atto-lang/atto-protocol-registry`, and `atto-lang/atto-formal-models`):
- **Architecture IR:** [Architecture IR v1](architecture-ir-v1.md), [Architecture identity envelope v1](architecture-envelope-v1.md), [IR graph projection reconciliation v1](architecture-ir-reconciliation-v1.md), and [Unified architecture envelope v2 candidate](architecture-envelope-v2-candidate.md) (`reference/architecture-ir/`, `reference/atto-arch/`).
- **Graph verification & certificates:** [Graph verifier v1](architecture-graph-verifier-v1.md), [Closed communication cut certificates](architecture-closed-cut-certificates-v1.md), and [Bound path evidence](architecture-bound-path-evidence-v1.md) (`reference/architecture-verifier/`, `reference/atto-arch-verifier/`).
- **Directional protocol compatibility:** [Directional record compatibility v1](protocol-directional-compatibility-v1.md) (`reference/protocol-registry/compatibility.mjs`).
- **Deployment closure & SMT proof replay:** [Deployment build closure and protocol seam review](architecture-deployment-closure-and-seams-v1.md), [Bounded rollout search](architecture-bounded-rollout-search-v1.md), and the 20 SMT-LIB2 obligations under `formal/architecture-models/`.

A complete graph certificate covers the supplied graph, not extraction completeness or runtime refinement. Cross-backend tests must compare normalized output and rejection diagnostics from real compiler execution, with positive controls to distinguish syntax rejection from semantic rejection.

## GitOps planning

`atto deploy plan`, `diff`, `explain`, `graph` and `check` are proposed CLI operations. Compare desired exact Git tree and actual deployed immutable artifact inventory, not merely adjacent commits. Use compiler/toolchain/dependency/config/state/protocol fingerprints, both base and head graphs, and existing conservative workspace analysis. Union independently derived build seeds and reverse transitive build closure; graph changes conservatively select all current units until a finer verified algorithm exists. Communication edges alone do not imply static rebuild; changed contracts require directional mixed-version compatibility checks. State changes require migration review. Retired units are candidates only; no implicit destructive apply.

Planning grants no authority. Apply is separately authorized, rechecks live inventory/epoch and exact artifact identity, handles unknown outcome and durable operation receipts, and uses std.theatre.deployment for qualified actor upgrades. Never automatically restart a process where a supported compatible actor-level upgrade is independently verified; never pretend an unsupported hot load succeeded.

## Acceptance gates

1. Parse both architecture spellings to one semantic node, preserve ordinary identifier use elsewhere, and round-trip format.
2. Verify complete inferred graph plus declared constraints; forbid direct/indirect bypass and reject unknown graph data.
3. Emit equal canonical IR for equivalent declarations across supported compiler targets; source-only/host-model tests are not guest evidence.
4. Compare deployment decisions against real source and observed artifact changes, including transitive static dependencies, graph edits, mixed-version protocol pairs, migration and drift.
5. Independently check certificates; record exact commit/tree, compiler artifact, target and actual test execution. Unsupported targets fail explicitly.
6. Preserve existing explicit suspension, mandatory error obligations, actor ownership, scoped capability and hot-loading rules.

Reference implementation provenance: folded histories and tags from `atto-arch` (`atto-arch/pull/1..2`), `atto-arch-verifier` (`atto-arch-verifier/pull/1..2`), `atto-protocol-registry` (`atto-protocol-registry/pull/1`), and `atto-formal-models` (`atto-formal-models/pull/1..3`), plus `atto-deploy.rs` and `atto-platform-conformance#1929`. No production provider, parser or compiler is certified by this draft.
