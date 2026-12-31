# Atto Theater: workspace and deployment units v1

Status: PROPOSED; syntax, commands and implementations are not certified. Extends [Theater v1](atto-theater-v1.md) without new actor keywords. This is a portable developer application workspace, not a migration of compiler repositories or a hosted product control plane.

## Model
Workspace = source graph; package = compilation/import boundary; application = lifecycle composition; deployment unit = independently versioned, scaled and rolled back artifact; isolate/process = resource and trust boundary. None implies a one-to-one mapping. Multiple units may be co-located in development; production may place units separately. Stable virtual identities remain independent of deployment and node placement (chapter 20). No physical pointer or borrow may cross a transport boundary.

Illustrative TOML, pending integration with existing package discovery and manifests:
```toml
version = 1
[workspace]
members = ["apps/orders", "apps/payments", "packages/contracts"]
[units.orders]
root = "apps/orders"
dependencies = ["packages/contracts"]
[units.payments]
root = "apps/payments"
dependencies = ["packages/contracts"]
```
Each application has its own entry point, existing package manifest, target, artifact identity and lifecycle. A workspace lock pins transitive dependencies and compiler/runtime profiles. Environment configuration and secrets are outside source artifacts. Permissions and resource ceilings are explicit and separately enforced by the target runtime; co-location cannot broaden grants.

## Build planner
Candidate commands: atto workspace check; atto build --unit orders; atto plan --base BASE --head HEAD. Commands are design targets only. Derive affected units from exact Git trees and validated package/import graph, not only workflow path filters. Include changed, removed and renamed inputs, reverse transitive consumers, compiler/toolchain/lock/config changes. Unknown inputs conservatively rebuild all or fail closed; missing dependency metadata must never imply no work. Path containment, deterministic ordering, unique stable IDs, no unresolved dependency cycles (unless separately specified), immutable pins. No automatic deployment during planning.

Build impact is not release authorization: a shared contract change may require multiple rebuilds without forcing simultaneous rollout. Each unit has a separate release record and independently approved promotion. Validate required inter-unit protocol compatibility before release.

## Admission gates
1. Independent leaf edits select only the owning unit; shared dependency edits select all transitive consumers.
2. Renames/deletions and graph/lock changes cannot be missed; clean plans deterministic.
3. Build orders from a workspace root and an explicit unit without acquiring payment privileges.
4. Same actor identities and externally observable domain behavior for one-process and split-unit profiles, with explicit remote failures.
5. Pin exact source tree, unit inputs, compiler/runtime profile and artifact digest; no claim of deployability from planner-only tests.

Next: Rust host reference planner in a proof-of-concepts repo; CLI integration after package compatibility review; guest fixtures in atto-platform-conformance; runtime adapters in atto-source.*. Existing stack CLI roles and independent packages are not replaced by this proposal.

## Two-tree planning and retirement
Authenticate and validate both base and head package graphs, including stable unit identifiers and exact dependency identities. A graph change conservatively rebuilds all remaining deployment units until a finer independently verified impact algorithm exists. A removed unit or a unit that ceases to be deployable is a **retirement candidate**, not a delete instruction. Retirement requires separate authorization, dependency and live-traffic checks, state-retention/migration review, and a reversible or explicitly approved forward-recovery plan. The build planner never mutates running infrastructure. A graph permutation with identical canonical members is not a graph change. The experimental planner and bounded closure model are in [atto-proof-of-concepts #12](https://github.com/atto-lang/atto-proof-of-concepts/pull/12); the model is not execution evidence for Rust or deployed Atto actors.

## Experimental manifest-to-graph adapter
[PoC #12](https://github.com/atto-lang/atto-proof-of-concepts/pull/12) now contains a deliberately restricted single-line TOML-subset parser that emits the existing Rust planner's member shape. For this prototype, every workspace member must declare a stable ID, root and explicit dependency list, including nondeployable libraries:
```toml
[packages.contracts]
root = "packages/contracts"
dependencies = []
```
Dependencies in the manifest name member roots; the parser resolves them to canonical IDs. Missing dependency metadata, duplicate IDs/roots, overlapping roots, cycles and ambiguous path aliases are errors. This prototype is not a full TOML implementation, package discovery or independently verified compiler import graph. Before production use, validate package/import metadata against both exact Git snapshots, reject unsupported filesystem objects, and compare inferred compiler dependencies with declared edges. A missing or discrepant edge must fail closed or conservatively rebuild all applicable units. Never authorize deployment from this parser. The 4 positive and 21 negative parser checks executed in the authoring JS runtime; exact-head hosted CI remains pending.
