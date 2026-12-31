# Distributed Theater execution qualification v1

Status: DRAFT; implementation and guest execution NOT_EXECUTED. This is an integration plan for the merged [distributed Theater contract #853](https://github.com/atto-lang/atto-spec/pull/853), [architecture #764](https://github.com/atto-lang/atto-spec/pull/764), [keyed actors #439](https://github.com/atto-lang/atto-spec/pull/439), and [shared routing #443](https://github.com/atto-lang/atto-common-source/pull/443). Existing service architecture [#2](https://github.com/atto-lang/atto-language-specs.md/pull/2) remains complementary. No second grammar, registry, transport protocol or scheduler.

## Executable milestones

| Gate | Required observable result |
| --- | --- |
| D1 | Three independently launched processes use existing typed Proxy actor contracts; authenticated endpoint identity and incarnation, deadline, bounded admission, explicit outcome uncertainty. |
| D2 | Two simultaneously serving HTTP ingress instances route to the same service; stop one during requests, continue new requests on the survivor, distinguish admitted work from execution and unknown outcomes. |
| D3 | Fixed virtual shard projection and fenced keyed activation: move a partition; prior owner cannot publish after committed handover. |
| D4 | Bound messages, bytes, outstanding operations and retry budgets under overload, partition, reconnect and cancellation. |
| D5 | Durable inbox/outbox, snapshots, timers and workflows recover against declared storage failure model. Explicit deduplication retention; no universal exactly-once. |
| D6 | Deployment planner and control plane stage, drain, reconcile and roll back with exact expected generation; no implicit deployment on merge. |
| D7 | Multi-region policy: residency, locality, regional failure and independent consensus groups. Ordinary requests do not require consensus unless the declared operation does. |

Use Director for restart policy, Ensemble for membership/registry/pubsub, Runtime for mailbox and authenticated CONTROL, and Stage for execution/placement. Membership, subscription, routing eligibility and voting membership are distinct. Suspected/unreachable is not proof of death. A five-voter production profile is a candidate default; three processes are a minimum development fixture, not a production quorum mandate. Isolated actors independently copy or serialize/reconstruct guest data; no shared backing, even immutable. Supervisor and child lifetime ownership remain independent.

## Qualification and resource scope

Use existing target-profile inventory, not a new backend census. Start with Java and LLVM independent processes, then mixed .NET, Forge, Rust, Cranelift and supported JS/Wasm hosts. Browser, embedded, hardware and Mini only claim supported capabilities; do not demand cluster ingress from Mini. Every unsupported combination has an explicit profile reason. Preserve AOT requirements and checked bounded allocations.

Use existing simulation campaign/replay infrastructure. Inject partitions, reorder, duplicate, clock changes, crash between admission and receipt, storage failure, stalled drain and stale placement. Report safety counterexamples separately from progress under explicit fairness/network assumptions. Do not classify model-only or host-only evidence as guest proof. Acceptance requires actual compiled source, independent processes, artifact identity, stepful execution, positive/negative results and a replayable observation trace. No production qualification until all applicable gates close.
