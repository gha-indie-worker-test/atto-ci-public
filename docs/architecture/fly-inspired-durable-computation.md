# Fly.io-inspired durable computation

Status: proposed architectural direction, not an implemented guarantee.
Reference: https://fly.io/blog/design-and-implementation/

Fly Sprites demonstrate rapid creation, persistent storage, automatic sleep, object-backed immutable chunks, local metadata and expendable caches. Fly Machines and Sprites serve different workload profiles; do not assume object-backed storage is optimal for hot databases.

Atto principles: stable logical actor identity; disposable execution; explicit durability; cheap inactivity; demand activation; checkpoint/fork/migrate; local-first hosting; decentralized placement; gossip for discovery only; fenced ownership; typed capabilities; explicit execution effects; AOT only, compiler-managed reclamation, no tracing GC or interpreter. Trusted actors need not belong to TenantVMs. Hardware isolation remains an optional stronger boundary.

## Proposed semantic contracts
- FLY-001: ActorId survives activation, migration and recovery; IncarnationId and ownership epoch distinguish executions.
- FLY-002: Durable lifecycle: inactive, activating, active, quiescing, checkpointing, migrating, failed, retired. Transitions must be recoverable and idempotent.
- FLY-003: Acknowledged durability is defined by profile (local, replicated, remote committed). Never claim remote durability before data and manifest are committed.
- FLY-004: Local SQLite and immutable object chunks may implement durable storage; NVMe is expendable only when the selected durability contract permits.
- FLY-005: Checkpoints include schema/code version, committed state, mailbox cursor and capability descriptors; external resources require explicit rebind or rejection.
- FLY-006: Forks have distinct identities and writable state; immutable chunks may be shared; exclusive capabilities cannot be duplicated.
- FLY-007: Migration transfers ownership with monotonically increasing fencing epochs; storage and external effect gateways reject stale writers.
- FLY-008: Discovery may be stale; it never grants write authority. Routing supports redirects, bounded retries, deadlines, cancellation and backpressure.
- FLY-009: Reactivation is single-flight per actor ownership epoch; message delivery and deduplication guarantees must be explicit. No blanket exactly-once external effects.
- FLY-010: All fnc, mtd and routine contracts retain suspension, blocking, failure and relevant effects; location transparency is not colorlessness.
- FLY-011: Placement constraints include locality, residency, resource budgets, trust and isolation. Unsatisfiable hard constraints fail explicitly.
- FLY-012: Separate trusted shared actors, trusted isolated actors and untrusted TenantVMs; process and microVM hosting are optional deployment profiles.
- FLY-013: Checkpointing occurs at safe points; no raw pointer persistence or unchecked live borrow crossing a restore boundary.
- FLY-014: Hibernation releases reclaimable actor heap; durable state and mailbox obligations remain.
- FLY-015: Versioned runtime contracts support local and distributed implementations without requiring a specific cloud vendor.

## Verification obligations
Crash at each commit/migration boundary; stale epoch rejection; concurrent wakeup; fork capability rejection; cache loss; partition; duplicate message; schema upgrade; cancellation during checkpoint; recovery on another host; single-threaded and multithreaded guest parity. Formalize single-writer and acknowledged-durability invariants.