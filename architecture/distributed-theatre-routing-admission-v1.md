# Distributed Theater: ingress, routing and admission v1

Status: **OWNER-DIRECTED TARGET / NOT GUEST-EXECUTED** (2026-12-15). This is a refinement of [Theater v1](atto-theater-v1.md), [virtual actor identity](../spec/20-virtual-actors-directory-inspection.md), [runtime control loop](../language/runtime-control-loop-v1.md), and the declarative architecture/deployment work in [#764](https://github.com/atto-lang/atto-spec/pull/764). It neither adds grammar nor ratifies new public API names. Akka cluster sharding, Vert.x multi-reactor networking/event bus, Erlang supervision, and Cloudflare distributed ingress are architectural inspirations, not compatibility claims.

## 1. Ownership and boundaries

Extend the existing 17-path `std.theatre` namespace. No standalone component repos, second actor scheduler, independent service registry, or parallel remote-reference system.

| Existing owner | Refinement |
|---|---|
| Runtime / std networking | bounded async reactors, carrier-integrated readiness, transport, typed codecs, mailbox and flow-control accounting |
| Stage | placement, resource inventory, activation, drain, isolation, execution |
| Ensemble groups / router / registry | service groups, route selection, health hints, local-first and adaptive routing |
| Ensemble keyed / sharding / placement | stable keyed identity, versioned shard assignment and fenced handoff |
| Ensemble pubsub | explicit typed subscription, bounded fanout, demand and declared delivery semantics |
| Cluster | authenticated node membership, failure suspicion, topology, transport negotiation and partition policy |
| Director | supervised lifecycle and recovery, not per-request routing |
| Persistence | durable actor state, outcome ledger, replay, snapshots and external-effect integration |
| Application / deployment | desired-state reconciliation, deployment policies, ingress bindings and version rollout |
| Events / telemetry | bounded application events, traces and metrics, distinct from runtime CONTROL |

Ingress and internal mesh are logical capabilities composed from these modules and existing std networking; any additional public namespace requires a separately reviewed layout amendment. Proxy actors remain ordinary actors with independent identity and lifecycle, able to forward to actors on any permitted machine. Logical virtual references are distinct from Proxy and physical activation refs. Lookup/inspection does not activate; authorized invocation may. No network dependency for local use. Full distributed platform optional at link/deployment time; no mandatory Mini inclusion, GC, JIT or reflection.

## 2. Ingress and topology

Support multiple active ingress replicas, including on compute nodes. External public address ownership and availability require independently configured DNS, virtual IP, BGP/ECMP or external balancer; actor-level routing does not itself implement packet routing. Separate L4 connection ownership, L7 request selection and actor DATA admission. Never migrate live TCP connections implicitly. TLS termination and protocol-specific forwarding have explicit authority and limits. Trusted transport metadata is distinguished from untrusted request headers.

Node identity, incarnation, cluster membership, health suspicion, deployment generation, logical actor identity and activation fencing epoch are independent. Gossip and failure detectors produce hints, not authorization or proof of death. Consensus voters are distinct from application groups; five voters are a deployment default, not a requirement for all topologies. Small mesh, redundant gateways and regional hierarchical topology share a single logical addressing contract. A partition does not authorize duplicate owners. Preserve direct data-plane routing where authorized; Director/consensus is not a mandatory hop per message.

## 3. Route and admission contract

A route selection is advisory, never permission. Every request carries a bounded correlation identity, authenticated tenant/principal scope, target protocol, route-generation/compatibility information, deadline and forwarding budget. An admitted attempt checks current endpoint authority, allowed deployment graph, target capabilities, compatibility, destination generation, lifecycle state, and atomically reserved count/byte capacity. Validate before application dispatch. Do not confuse health or a cached route with permission. Local Sendable and remote Serializable rules remain distinct; no raw reference, borrow, native pointer or closure crosses a transport boundary.

Policy set: round robin, weighted, least outstanding/least mailbox, randomized power of two, rendezvous/consistent hashing, locality/deadline/resource-aware, bounded broadcast/scatter/gather. Policy selects only from eligible endpoints. Keyed routing honors authoritative assignment; arbitrary least-load selection cannot substitute a different keyed identity. Explicit sticky session policies never override revocation. Tie breaks, hash inputs, seed and policy version are explicit in deterministic profiles. Stale metrics degrade safely; hysteresis and randomized sampling avoid synchronized oscillation. Separate request retries from forwarding; neither resets original budget or deadline. Forward only to a strictly bounded next attempt, reject exhausted hops and repeated visits (bounded visited metadata); no unbounded redirects. Broadcast is bounded and reports per-target outcomes; quorum replies do not imply consensus.

## 4. Multi-reactor, flow control and delivery

Use existing scheduler/control-loop semantics and carrier-integrated readiness. Reactors deliver completions, not privileged supervisor CONTROL or arbitrary guest calls on registry locks. Suspend waiting actors without parking carriers; isolate truly blocking foreign calls in separately bounded pools. Do not require one thread per actor or assume a thread per reactor; support single-thread profiles. Backend-specific polling (epoll/io_uring/kqueue/IOCP/managed or host APIs) is not a semantic difference.

Bound counts, bytes, frame/decode depth, pending activation, correlation table, connections, stream windows and per-tenant reservations. Reserve coupled capacity atomically or reject with typed outcome; failure/cancel/close retire each reservation at most once. Flow-control grants are scoped to connection incarnation and stream, cumulative or uniquely identified, with checked arithmetic; duplicates cannot mint credit. Credit means capacity, not authority. No retry loop can amplify without a total attempt and deadline bound. Overload returns explicit rejection, backpressure or load shedding under configured policy. Reserve separate bounded runtime CONTROL/WAKE resources; ordinary DATA cannot impersonate or exhaust them.

An enqueue ACK means admitted, not executed or durable. Distinguish not admitted, admitted, processed, committed, failed and unknown. Timeout after possible execution is unknown; cancellation is a request, not proof of rollback. Retries of effects require declared idempotency, stable scoped request identity, matching payload and retention bounds; durable deduplication must be atomic with relevant state commit. External effects require cooperating idempotency/outbox; no universal exactly-once promise.

## 5. Placement, durability and operational policies

Reuse virtual actor directory, stable keys and deployment contracts. Separate stable shard mapping from current assignment, support weighted rebalancing with bounded movement and drain, stage private restoration before publication, fence stale owner commits at durable boundary. Fail closed if required authority is lost; expired lease alone does not stop a physical process. Keep local/volatile, durable single-authority, replicated and eventual profiles explicitly distinct. CRDT merge requires declared semantics, causal metadata, replica identity and safe tombstone reclamation; no substitution for linearizable ownership. Durable timers/workflows, mailbox replay and event sourcing require explicit settlement boundaries and schema evolution.

Plan topology-aware placement, autoscaling with cooldowns and quotas, graceful drain, mixed-version protocol compatibility, signed artifacts, canary/rollback, and telemetry with bounded cardinality. Existing deployment IR and planner remain canonical; no second DSL or apply path. Rollback cannot undo arbitrary committed side effects. Separate authentication, authorization and health; isolate untrusted workloads via independently qualified sandbox/process/VM boundaries, not ownership alone. Embedded/browser/real-time targets declare explicit capability limitations and reject unsupported operations rather than fake guarantees.

## 6. Delivery sequence and evidence

1. Shared route/admission contract and bounded reference checks (this slice).
2. Common-source policy reference + Java host integration against existing Proxy/Ensemble/Runtime; real two-process tests with positive and negative controls.
3. Typed actor routing, sharding/activation, transport negotiation, admission and distributed pubsub against independent conformance registry.
4. Active-active L7 ingress, graceful drain and capacity/latency-aware policies; externally qualified L4 ingress adapters.
5. Durable activation, replicated state, timers/workflows, cross-region topology, upgrades and deterministic fault simulation.
6. Native/managed/WASM and limited hardware profiles: independent exact-head execution and differential traces; profile-specific unsupported reasons.

Verification obligations: bounded forwarding, no admission by stale/unauthorized routes, no overcommit, duplicate credit cannot increase capacity, unknown outcome preservation, fenced shard commits, no stale CONTROL, monotonic deployment epochs, bounded fanout, no lost acknowledged durable state under declared fault model. Model topology changes, delayed/duplicated messages, asymmetric partitions, cancellation races, crash/recovery, mixed versions and overload. Separate bounded safety, conditional liveness, actual network/guest evidence and unbounded proofs. Record model version, bounds, assumptions, exact source SHA, backend/profile, toolchain, executed steps and result. Host-only oracle cannot certify compiler or network behavior. No backend passes asserted here.

The companion `tests/distributed-theatre-routing-admission-v1.test.mjs` is a small finite reference exploration for routing eligibility, bounded forwarding, credit accounting and outcome classification; it deliberately excludes actual transport, concurrency memory model, cryptography, storage and consensus.
