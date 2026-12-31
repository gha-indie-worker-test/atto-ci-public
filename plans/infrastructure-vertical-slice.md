# Infrastructure vertical slice qualification plan

Status: NOT_EXECUTED. This is a test plan, not evidence of implementation.

| ID | Scenario | Required assertion |
|---|---|---|
| INFRA-001 | Local and single-server deployment | Same application semantics and stable identity |
| INFRA-002 | Expand to three nodes | Placement constraints satisfied |
| INFRA-003 | Crash before checkpoint publication | Previous committed generation restores |
| INFRA-004 | Crash after publication | Acknowledged durable state restores within declared scope |
| INFRA-005 | Corrupt checkpoint | Integrity failure detected; no silent acceptance |
| INFRA-006 | Partition old primary | Stale epoch writes rejected |
| INFRA-007 | Migrate with in-flight messages | Declared delivery and ownership contracts preserved |
| INFRA-008 | Hibernate/reactivate | Durable state and mailbox obligations preserved |
| INFRA-009 | Duplicate delivery | Deduplication works within declared scope |
| INFRA-010 | Upgrade compatible schema | State preserved |
| INFRA-011 | Incompatible rollback | Rejected or explicit migration required |
| INFRA-012 | Reconciler crashes mid-operation | Recovery converges without duplicate forbidden effects |
| INFRA-013 | Unauthorized guest capability | Denied without affecting trusted actors |
| INFRA-014 | Telemetry correlation | Actor identity, epoch and operation trace linked |
| INFRA-015 | Deterministic failure replay | Same seed and schedule reproduce outcome |
| INFRA-016 | Single/multithreaded guest profiles | Declared semantics preserved |
| INFRA-017 | Ownership transfer across actor/guest boundary | No use-after-move or unauthorized sharing |
| INFRA-018 | AOT and reclamation | No interpreter or tracing GC dependency; resource retirement evidenced |

Harness requirements: seedable fault scheduler, fake clock, network partition injection, crash/restart, object-store conditional-write adapter, SQLite adapter and structured event log. Publish backend, commit, configuration, seed, commands and raw results. Rust-first harness; no Python implementation. Do not mark VERIFIED until executed with evidence.
