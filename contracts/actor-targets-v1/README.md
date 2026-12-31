# ActorTargets v1 conformance candidates

**TARGET / GUEST NOT_EXECUTED** · [spec draft #1202](https://github.com/atto-lang/atto-spec/pull/1202)

The source files are candidate fragments for future compiler runners.
Compile one Relay definition per case in a fresh package. For positive
execution, embed wiring.atto in an explicitly authorized supervisor hook
with checked error propagation. Supply ready integer DATA sinks and await
Relay readiness before injecting mail. No implicit root spawn, numeric
actor lookup, print transport or host interpretation of guest source.

| Source | Required outcome |
|---|---|
| relay.atto + wiring.atto | Two different authorized sink classes accepting int both admit 7 from one receive turn. Relay records 2. |
| wrong-type.atto | Reject bool to int at broadcast. |
| direct-read.atto | Reject projection of a sealed target field. |
| nested-write.atto | Reject a send effect inside a critical-write callback. |

Require a specific diagnostic at the offending operation and no executable
for each negative. Rejection of the new syntax alone means unsupported.
Also test an indirect broadcast under critical-read, a missing send effect,
a transfer-only value, a CONTROL handle and 257 entries. Reject duplicate
aliases at construction without publishing any edges.

## Runtime vectors

Use fresh sinks per row, gated from draining during admission. Queue capacity
is two. Number sinks by fixture identity, independent of runtime handle or
placement. Bind edges before revoking, closing or restarting sinks.

| Case | Stimulus | Expected observations |
|---|---|---|
| Empty | No edges, payload expression increments a counter | One evaluation, both report counts zero, no enqueues |
| Graph stages | Separate runs with 1, 32, 40 and 256 sinks in reverse order, send 7 then 8 | One evaluation per broadcast, all admitted, each sink drains [7,8] |
| Mixed | Edges [5,2,3,1,4,0], prefill 2 with [10,11], replace 3, close 1, revoke and replace 4, broadcast 9 | [Admitted,Full,Stale,Closed,Denied,Admitted], count 6, admitted_count 2. Only 5 and 0 gain a 9. |
| Shared | A targets [0,1], B targets [1,2]. Sequence admissions A(6), B(7), A(8) | Final report [Admitted,Full]. Sink 1 drains [6,7]. |
| Failure | Abort payload evaluation before first attempt | No admissions, release snapshot and temporary storage once |

Capture ordered slot attempts, report fields, sender and destination
incarnations and independent receive traces after explicit drain. Compare
per-mailbox FIFO without imposing global receive order. No retries, inline
receives or stale delivery. Test admission rollback under resource pressure,
teardown and restart with zero outstanding reservations. Record exact guest
source and compiler hashes, sealed AOT artifact, JIT-off runner steps and
cleanup counters per backend. Separate guest allocation evidence from host GC.

## Local reference checks

From this directory run

```sh
rustc --edition=2021 --test oracle.rs -o /tmp/actor-targets-tests
/tmp/actor-targets-tests
```

The Rust tests model bounded queues, admission order, revocation, generation
fencing, evaluation counts and wiring failures. They do not parse the
fixtures, simulate tenant authorization, prove cleanup or certify any guest.
The earlier [typed message oracle](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/pull/740)
covers sends and receives. This proposal adds a fixed target list and
per-slot admission semantics.
