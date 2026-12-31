# Nix-inspired deployment generations and GitOps impact v1

Status: DRAFT, no deployed service or backend support claimed. Extend [Theater workspace deployment](../architecture/theater-workspace-deployment-v1.md) and [actor deployment API](../architecture/actor-deployment-api-v1.md), not a competing loader or commercial control plane. Coordinate with [declaration grammar PR #711](https://github.com/atto-lang/atto-spec/pull/711) and CLI workspace planner #51; no new syntax or mutation authority.

## Plan vs realize vs activate

A deployment generation is an immutable desired-state manifest with verified build outputs and runtime closures, architecture graph digest, target/profile, protocol/state/ABI/effect/capability contract IDs, migration and health-check identities, placement policy, retained-artifact references and provenance. Secret values remain outside artifacts and receipts; use scoped versioned references and enforce policy at activation. A logical environment has an observed generation/epoch, separate from actor incarnation, code generation and routing epoch. A plan binds base and head source snapshots, observed environment epoch and desired generation, policy identity and per-unit reasons. It is read-only and not deployment authorization.

Derive changes from both authenticated graphs and exact source snapshots; track deletion, rename, membership, lock and toolchain changes. Use Zed for verified package pins, Atto for semantic graph and deployment dependencies. Missing graph/closure information blocks or conservatively selects affected units, never implies no work. Keep build, link, test, stage, migration, activate, restart, retire and revalidation decisions distinct.

| Edge kind | Candidate effect |
| --- | --- |
| compile/interface | rebuild consumer if semantic contract or embedding witness changes |
| inline/link | rebuild or relink consumer on required implementation change |
| runtime artifact | repackage/revalidate affected closure |
| directional actor protocol | check compatibility both ways; coordinate rollout if needed |
| state/schema | migration, compatibility and retention check |
| capability/policy | revalidate authority at activation |
| startup/health | dependency-aware staging and health gates |
| verification | invalidate covered proof/test receipts |

Unchanged independently deployable implementations are not automatically restarted. A changed package or public signature does not by itself mandate simultaneous deployment; rollout ordering must respect mixed-version compatibility. Missing compatibility evidence blocks activation. Removed units are retirement candidates with separate authorization and state retention, never automatic deletes.

## Generations

1. Materialize exact verified artifacts and reserve bounded old/new resources.
2. Stage without routing or live dispatch authority.
3. Validate policy, compatibility, migrations, health gates and receipts; recheck expected epoch.
4. Commit with fenced compare-and-swap on qualified targets. Single-scope publication may be atomic; distributed activation is not globally atomic unless specifically proven. Report partial or unknown outcomes and reconcile before retry.
5. Retain prior generation closures by leases until explicit retention policy permits release and runtime retirement is complete.

Canary, rolling and blue-green are strategies over existing deployment API operations, not substitutes for authority, quiescence or compatible schemas. Actor hot upgrade preserves logical identity only under its existing contract. Rollback is a fresh operation/generation referencing prior artifacts and requiring current policy plus reverse migration or compatibility evidence. External effects, irreversible data writes and schema changes are not undone by artifact rollback. Classify rollback as safe, requires compensation, or unavailable. Reconciliation must not blindly replay an unknown outcome.

Candidate UX: atto deploy TARGET --plan (read-only), atto deploy TARGET --apply-plan ID (explicit authorization), atto generations TARGET, atto rollback TARGET --generation ID --plan, atto diff TARGET FROM TO. CLI naming remains subject to existing deployment API/CLI review; no automatic production deployment on Git merge without an independently configured policy and authorized control plane.

## Acceptance and formal methods

Model bounded generation/lease/epoch state machine: stale plan cannot win; unauthenticated artifact never activates; at most one publication per expected epoch; failed stage leaves current generation intact; retained/live closures survive GC; retry after uncertain outcome reconciles; rollback never bypasses migration or current policy. Test two-tree impact on leaf change, shared contract change, deleted unit, unknown edge, lock update, policy change and mixed protocol versions. Verify real target activation/health/retirement separately. All NOT_EXECUTED here; model checking would not by itself prove distributed deployment safety.

Reference: [Nix profile generations and rollback](https://nix.dev/manual/nix/2.19/command-ref/nix-env/rollback). Reuse immutable-generation concepts, not assumptions about reversing external state.
