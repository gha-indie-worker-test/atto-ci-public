# Declarative distributed architecture v1 — Hale-inspired proposal

Status: **DRAFT / NOT RATIFIED / NOT EXECUTED**. Tracks [#708](https://github.com/atto-lang/atto-spec/issues/708#issuecomment-7703384520). The owner-directed declaration names `define architecture`, alias `define arch`, `define deployment`, and `define topic` are the design direction; exact grammar, modifiers, API signatures and guarantees below require review. [Hale](https://github.com/hale-lang/hale) inspires compiler-visible topology, placement and verification, not a replacement actor model.

## 1. Scope and existing contracts

Extend [Theater](../architecture/atto-theater-v1.md), [workspace and deployment units](../architecture/theater-workspace-deployment-v1.md), and [actor deployment API](../architecture/actor-deployment-api-v1.md). Keep `std.theatre`, Director, Ensemble, Runtime and existing ActorGraph/protocol analysis authoritative. No new scheduler, separate framework repository, implicit remote I/O, or general live replacement of functions/classes/modules. Build graph, deployment topology and actor supervision graph are different relations. Workspace planner's two-tree conservative invalidation stays authoritative until a refined algorithm is independently validated.

## 2. Candidate declaration surface

Illustrative only; not parser fixtures. All component/topic identifiers are resolved nominally, and actual binding syntax must be reconciled with existing type and actor declarations.

```atto
define topic OrdersCreated<OrderCreated> as
  delivery: at_least_once
  ordering: per_key
  partition_by: order_id
  capacity: 1024
end

define architecture Commerce as
  component gateway: Gateway
  component orders: Orders
  component payments: Payments
  component analytics: Analytics

  connect gateway -> orders
  connect orders -> OrdersCreated
  connect OrdersCreated -> payments
  connect OrdersCreated -> analytics

  invariant:
    analytics cannot reach payments
end

define deployment Local for Commerce as
  place gateway on process("app")
  place orders on process("app")
  place payments on process("app")
  place analytics on process("app")
  bind OrdersCreated over local_queue
end

define deployment Split for Commerce as
  place gateway on process("gateway")
  place orders on process("orders")
  place payments on process("payments")
  place analytics on process("analytics")
  bind OrdersCreated over durable_broker
end
```

The shorthand connection expands to a resolved typed output/input port pair; ambiguity is a diagnostic, not implicit broadcast. Topic membership and subscription stay distinct. Both deployments must implement the same declared contract: a volatile local queue alone cannot satisfy durable delivery if declared; a qualified persistent local adapter is required for durability. All remote effects use explicit suspension, typed error/timeout/cancellation handling and transfer-safe payloads. Local zero-copy ownership transfer is an implementation optimization only when legal; no raw pointer or borrow crosses a process. No assumption of exactly-once execution.

## 3. Canonical IR and trust boundaries

Proposed schema v1 (abstract record shapes, not wire encoding):
- ArchitectureIR: schema_version, semantic_revision, application_id, component table, ports, topics, routes, supervisor scopes, dynamic_spawn_envelopes, claims.
- Component: stable nominal ID, actor/application type, interface digest, effect set, capabilities, trust domain, deployable unit, target requirements.
- Port: owner ID, direction, payload schema and protocol digest, required effect, admission and failure contract.
- Topic: ID, schema digest, ordering scope, delivery mode, durability, queue count/byte limits, overload behavior, authorization and subscription policy.
- Edge: unique ID, source/destination resolved port IDs, kind DATA or CONTROL, protocol identity, delegation ceiling. Topic publication/subscription are separate directed edges; broker forwarding and permitted dynamic edges enter the conservative reachability graph. CONTROL is runtime-authenticated, never user-forgeable DATA.
- DeploymentIR: architecture digest, environment, unit placements, replica ranges, transport bindings, resource ceilings, credentials references (never secrets), compatibility policy.
- ArtifactManifest: exact source commit/tree, dependency graph, compiler/toolchain/profile and artifact digests, architecture/semantic revision, import/export protocols, capabilities, code/route generations and schema digests.

Canonical IDs include package identity and namespace; reject collisions, missing required fields, unknown versions and duplicate map keys. Sort set-valued collections by stable ID; preserve sequence order where semantic. Specify canonical encoding with golden bytes before signing; domain-separate hashes for architecture/deployment/artifacts. Hashes alone do not authenticate producer or authorize deployment. Deterministic output must exclude timestamps and host paths unless explicitly outside semantic digest.

## 4. Compiler / linker lowering

1. Parse declaration names only under the approved grammar/feature gate; retain spans. Alias normalizes without semantic change.
2. Resolve nominal actors, ports, topics and protocol identities; verify all reachable message operations against graph/effect/capability facts derived from HIR/MIR. Reject unresolved routes or use declared, bounded dynamic envelopes with runtime admission. No inferred authority.
3. Construct canonical graph; check directions, duplicate IDs, schema and protocol compatibility, tenant boundaries, supervision separation, positive resource limits and finite topology assumptions.
4. Compute reachability using directed graph closure with conservative broker forwarding and permitted delegation. For denied pair (s,t), return a shortest deterministic witness path (BFS with stable neighbor order); no witness means no path in this graph only. Distinguish required gateway claims: remove approved gateway set and test whether forbidden bypass remains. Denied reachability includes possible, not merely observed, traffic.
5. Lower deployment independently: placement/transport capabilities must refine declared behavior. Validate replica bounds, finite budgets (checked integer arithmetic), trust domain constraints, queue admission, broker and schema compatibility. Unknown transport guarantees fail closed. Do not silently replace remote ordering/durability with weaker local semantics.
6. Emit artifact manifests; distributed linker verifies exact artifact/protocol/target identities and all endpoint requirements across independently compiled units. Remote schema compatibility is directional and version-specific; do not trust an identical version label. Reject unknown or stale route generation and mismatched authorization ceilings.
7. Runtime authenticates admitted manifests, capability/tenant/route epoch and payload schema at boundaries; enforce envelopes, admission limits, revocation and stale incarnation fencing. In-flight cancellation/timeout can mean outcome unknown, not proof of nonexecution. Deduplication needs explicit idempotency key scope and durable atomic outcome recording; no universal exactly-once promise.

AOT requires statically emitted codecs, dispatch descriptors, effect metadata and admitted target adapters; no mandatory reflection/JIT/GC. Unsupported deployment profile reports deterministic reason, never a simulated weaker pass.

## 5. Verification obligations

- Graph safety: all actual communication edges are a subset of declared authorized edges (closed-world), or admitted by runtime envelope (open-world). Reachability is an overapproximation; reject unknown edges in strict mode.
- Noninterference: graph reachability alone does not establish timing/storage covert-channel freedom. Only claim authorized route safety under stated graph completeness assumptions.
- Placement/resource: SMT or checked finite search; prove constraints with explicit maximum replicas, payload sizes, queue limits and arithmetic ranges. No finite resource claim with unbounded replicas or messages.
- Protocol safety: linear/session state machines, ownership and suspension effects; prove no unauthorized transition. Cycles are not deadlocks by themselves.
- Liveness: model queue capacities, scheduling fairness, message loss/retry, partitions, process crashes and recovery; bounded model checking produces counterexamples or bounded results, not universal liveness proof. Under indefinite partition no unconditional progress claim.
- Upgrades: stage, validate and atomically activate route generation; stale traffic rejected or explicitly compatible/drained. Follow existing actor-only hot-upgrade API; process replacement is distinct. Rollback may require forward recovery if state migration irreversible.

Proof receipt includes obligation ID, graph/model digest, assumption set, proof/checker version, bound/fairness, result and counterexample, source/compiler/artifact/target identity. Separate static graph checking, bounded exploration, solver certificates and independent proof replay.

## 6. GitOps and deployment implementation

Rust-first `atto deploy check/plan/diff/apply/verify/rollback` candidate command family, reconcile with current CLI catalog and workspace planner. Pure plan pins base/head trees, graphs, lockfiles, compiler and configuration inputs; compare added/removed/renamed paths, ABI/schema and runtime profiles, use reverse transitive dependencies. Missing metadata fails closed or rebuilds all. Rebuild, revalidate, redeploy and retire are distinct sets; retirement is a candidate requiring separate authorization. A source-only leaf implementation change need not redeploy compatible consumers. A shared schema change revalidates all affected directions. No automatic apply upon Git merge; separately authorized promotion uses immutable artifacts, expected live epoch, idempotent operation ID, bounded reservations, staged rollout and post-deploy verification. Concurrent stale plans fail without partial admission. Secrets stay external.

Initial target: local process plus separate processes with explicit transport; cluster/Kubernetes generation later with the same validated plan, not a second source of truth. Deployment plan is not proof of actual live state.

## 7. Incremental delivery and admission

M0: canonical IR, deterministic serialization, graph/reference oracle and diagnostics. M1: closed graph with typed topic in local and split processes; positive runtime outcomes plus failure injection. M2: independently compiled mixed-backend units, distributed manifest linker and version mismatch negatives. M3: bounded protocol/upgrade models and dependency-aware GitOps; integrate existing planner. M4: supported cluster adapters and enforced dynamic envelopes.

Spec owns semantics; common-source owns shared IR/fixtures; existing static-analysis and borrow-checker own analyses; each atto-source.* implements lowering and runtime primitives; Rust CLI owns orchestration; platform-conformance and compilers-parity-testing own independent evidence. Use the canonical architecture/GitOps candidate inventory (14 profiles at audit time); new cases start NOT_EXECUTED. Profile/tier or alias classification is not ratified here. No syntax rejection qualifies as a semantic negative unless matched positive parses/types/executes. No host model, zero-step CI, source integrity or manifest self-assertion qualifies as guest execution.

Open decisions: exact declaration grammar/port syntax; supported first transport and durability profile; canonical byte encoding; explicit protocol/claim DSL; dynamic envelope model; receipt trust root; CLI command reconciliation. No implementation or grammar ratification in this proposal.

## 8. Reconciliation and deploy admission refinement (draft)

The existing architecture/GitOps contract and declarations under review remain canonical; do not create a second grammar, profile inventory or planner. [Platform conformance ARCH registry](https://github.com/atto-lang/atto-platform-conformance/blob/main/contracts/architecture-gitops-v1.json), [scoped completeness #2063](https://github.com/atto-lang/atto-platform-conformance/pull/2063) and [closed-cut certificate #2067](https://github.com/atto-lang/atto-platform-conformance/pull/2067) own the graph completeness baseline. A known forbidden path refutes a claim even if other edges are unknown. Absence of a known path is not proof unless the projected reachable cut is complete; unknown outgoing sources outside that cut need not invalidate a scoped claim. Strict deployment admission still requires the appropriate independent completeness and runtime-envelope checks. A certificate is valid only for the exact graph/projection/claim and authenticated extraction identity; any relevant change invalidates it. Keep `atto-language-specs.md#2` actor service fencing complementary, and CLI #51/#61 authoritative for existing workspace/build preview; no duplicate resolver.

Candidate atomic admission: let cap be the policy ceiling and live the currently reserved resources, with 0 <= live <= cap. First derive each unit's exact nonnegative cost from checked replica counts, payload/storage costs and transition overlap (not untrusted self-reported totals). For a two-unit request a,b, require a <= cap-live and b <= cap-live-a, in that order. In general subtract each validated cost from the remaining budget; avoid unchecked sums or products. Require verified authorization, compatibility, expected current epoch and nonexhausted generation range before publication. Denial leaves the modeled reservation and epoch unchanged; actual physical rollout needs a separate staged reservation/cleanup protocol and concurrency refinement. An accepted request increments the generation without wrapping. Apply idempotency is separate from retry transport.

Transport qualification requires implication from each required capability to the authenticated actual adapter capability (durability, ordering scope, authentication, retry/delivery semantics). A Boolean model is insufficient for real transport behavior; refine ordering scope, persistence failure model, delivery and acknowledgment contracts separately. The companion [conformance draft #2066](https://github.com/atto-lang/atto-platform-conformance/pull/2066) contains a locally executed abstract SMT model with six safety/equivalence violation queries UNSAT, two positive controls SAT and eight weakened-guard controls SAT. No compiler, runtime or deployment implementation is certified. Use the current canonical 14-profile candidate inventory and its per-case evidence gates; this draft does not ratify tier classification or alias profile mappings.
