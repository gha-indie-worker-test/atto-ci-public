# Theater distributed process acceptance v1

DRAFT / all rows NOT_EXECUTED. Additive to [Theater #849](https://github.com/atto-lang/atto-platform-conformance/pull/849), [spec #853](https://github.com/atto-lang/atto-spec/pull/853), [shared policy #443](https://github.com/atto-lang/atto-common-source/pull/443) and existing architecture/GitOps evidence. IDs below are proposed scenario names, not new canonical registry IDs; reconcile before registration. Existing successful component tests are dependencies, not duplicated credits.

## Scenario table

| Scenario | Real execution and assertion |
| --- | --- |
| two_ingress | Launch two listeners plus a worker process; send requests through each and require independent observed responses. |
| ingress_stop | Stop one listener during active traffic; survivor serves new requests; interrupted requests have explicit terminal or unknown outcomes. |
| worker_restart | Restart worker with fresh incarnation; stale route is denied; new route admitted only after readiness. |
| partition_rejoin | Separate transport, resume; no false death proof, no stale admission; retry budget remains bounded. |
| pressure | Saturate mailbox and byte quotas; reject excess explicitly, settle accepted work, restore credits after drain. |
| key_move | Migrate a keyed partition under committed generation, reject old-owner effects, preserve acknowledged durable state. |
| deadline | Forward across two routes using remaining budget; no deadline reset; delayed operation is not assumed unexecuted. |
| cancellation | Cancel pending and running work separately; observe settlement and distinguish unknown remote outcome. |
| durable_recovery | Crash after durable intent and before receipt; restart and reconcile without duplicate committed effect within declared scope. |
| mixed_backend | Java-to-LLVM and LLVM-to-Java compiled actor request/reply, then .NET and other supported peers; same nominal schema and documented codec. |
| control_separation | Ordinary DATA does not grant supervisor CONTROL; allowed supervisor lifecycle transition works. |
| isolated_copy | Independent guest ownership; source mutation after send cannot change recipient bytes. |
| deploy_drain | Stage replacement, drain prior generation, preserve admission and state fencing; no stale command effects. |
| simulation_replay | Reproduce injected schedule using existing replay contract and compare normalized trace; retain minimized failure. |

## Harness obligations

Use existing Rust test/replay tooling, isolated loopback or explicitly authorized test network, bounded wall-clock deadlines, process cleanup and independent logs. Collect source and compiler SHA/tree, artifact digest, profile, process IDs/incarnations, route generations, workload IDs, monotonic observations and actual exit status. Preserve log identity and verify executed job steps; reject missing/skipped positive or negative cases. A selector, simulated topology, schema validation or host-only run cannot certify compiled guest transport. Use the existing target inventory and classify each applicable ordered backend pair separately; unsupported cases need independently reviewed profile reasons. Run local and mixed pairs before claiming five-backend or broader parity.

Formal follow-up uses existing models: single committed owner per key, credit conservation, no publication after retired epoch, immutable admission receipts, conditional liveness after recovery. Model assumptions, search bounds and mutation controls are distinct from physical execution.
