# Plan cross-backend qualification for eight workspace libraries

Draft proposal · NOT_EXECUTED · No implementation or backend support claimed.

Use a fresh workspace W with note A linking to B, revision 7 and an independent peer P. Pin fixtures, schemas, tokenizer and vector provider. Replace wall-clock sleeps with controlled barriers at durable writes, publication and acknowledgement.

| Case | Unit | Stimulus | Required observation |
| --- | --- | --- | --- |
| WS01 | `std.vault` | Race two writes from 7, drop the winner’s reply and retry its ID | One revision 8, one conflict, same winning receipt |
| WS02 | `std.blob` | Upload in chunks, corrupt the last chunk, then retry cleanly | No partial reference, verified bytes after retry, foreign workspace denied even with ID |
| WS03 | `std.snapshot` | Pin 8, edit to 9, restore 8 against 9 | Revision 10 has contents of 8. Unknown schema leaves 10 unchanged |
| WS04 | `std.eventlog` | Append two events at tail 0, restart before reply and resend | Positions 1 and 2 only. Changed payload under same command ID rejected |
| WS05 | `std.sync` | Partition W and P, delete versus edit, deliver twice in both orders | One conflict with both versions. No silent loss. Same resolution replicated to both peers |
| WS06 | `std.graph` | Add B → A, traverse, rename B and remove A → B | Each reachable node visited once, stable B identity, no remaining backlink from A |
| WS07 | `std.index` | Skip revision 8 and submit 9, then rebuild and compare with sequential application | Gap detected, no false watermark, equal postings and backlinks at 9 |
| WS08 | `std.search` | Query 8 while indexed at 7, revoke B before next page, switch vector dimensions | Strict lag, invalidated cursor, no B snippet or count, incompatible vectors rejected |

## Combined restart case

Project WS04 into a vault. Stop the process after publication and before indexing. Recover using the projection cursor, rebuild the index and compare with an uninterrupted run. Require the same object identities, event positions, graph and deterministic text ranking. A network observer must see no outbound requests in offline mode.

## Evidence to collect

Run each applicable case with identical positive and negative .atto fixtures under single-threaded and multithreaded guest scheduling. Include cancellation under a full queue and check for leaked pins, writers and subscriptions. Record backend and runtime commits, shared source lock, guest artifact, target, scheduling mode, fault point, actual trace and executed job steps. Record guest AOT and guest GC independently of host configuration.

All cases start NOT_EXECUTED. Report unsupported capabilities separately. An absent semantic provider must return a typed unsupported result. Passing that negative case leaves positive semantic retrieval unverified. Host simulations cannot establish guest parity.

## Cross-compiler actor durability

Use the [reactivation proposal](https://github.com/atto-lang/atto-spec/pull/940) and [proof obligations](https://github.com/atto-lang/atto-formal-verification/pull/131). Start with counter 41, epoch 7 and an empty durable inbox. Inject one increment with stable ID M. Capture committed positions and receipts independently of process-local logs.

| Case | Injection | Required observation |
| --- | --- | --- |
| DA01 | Append M during drain, kill after handoff before wake notification | Recovery finds M. Final counter 42 and one consumption receipt |
| DA02 | Race two restorers, then resume the old owner | One current writer, old commit rejected and no stale authoritative reply |
| DA03 | Kill before and after publishing state plus cursor, retry M | Recover 41 with M pending or 42 with M consumed. Finish at 42 |
| DA04 | Supply a corrupt image, wrong tenant or unsupported codec | No guest turn, no implicit reset, retained work and bounded failure |
| DA05 | Attempt eviction while holding a live borrow or suspended invocation | Defer eviction, preserve accounting, succeed only after verified retirement |
| DA06 | Cancel a timer before admission and deliver its delayed generation | No stale firing. A newly scheduled generation still fires |
| DA07 | Revoke a required capability while dormant | No authority from snapshot bytes and no partial dispatch |

Run same-backend restart first for Java, Rust, LLVM, .NET, Cranelift, JS, Forge and Wasmtime. For each declared portable profile, repeat DA01 and DA04 in both producer/consumer directions across distinct backends using the same schema and guest sources. Record both artifact identities, image format, execution modes and actual process termination method. Compare semantic outcomes across schedules. A simulated process stop cannot establish crash durability. Keep missing runs NOT_EXECUTED and explicitly unsupported profiles separate.

## Qualify bounded long-running execution

Use the [admission contract](https://github.com/atto-lang/atto-spec/pull/940) and [finite accounting model](https://github.com/atto-lang/atto-formal-verification/pull/131). Freeze the workload, budgets, host limit, allocator, workload seed, plateau tolerance, throughput floor and cleanup deadline before each run. Capture every accounting transition with a bounded online invariant checker. Sampling RSS alone can miss transient violations.

| Gate | Stimulus | Required result |
| --- | --- | --- |
| BM01 | Compile a scratch borrow across await, duplicate a reservation, hide an unmetered allocator behind an indirect call | Strict build rejects each before executable output. Admit a bounded owned frame as control |
| BM02 | Request exactly remaining capacity, one extra byte, overflowing alignment and zero-byte messages | Exact fit succeeds when all dimensions permit. Failures leave counters unchanged. Item cap still applies |
| BM03 | Race sibling reservations and opposite transfers at full parent quota | No double spend or stranded partial charge. Refused transfer leaves the sender intact |
| BM04 | Race cancellation, timeout and completion, then deliver an obsolete release token | One finalizer. Pending free remains charged. An old token cannot refund a new allocation |
| BM05 | Repeatedly retain a tiny slice, suspend a large frame, or create a deep drop chain | Charge backing capacity. Bound native stack and drop work per turn. Finish cleanup without further user mail |
| BM06 | Hold a snapshot reader while repeatedly rebuilding, compacting and rolling over runs | Old and new generations fit simultaneously or admission fails. Resume after confirmed release |
| BM07 | Hibernate many identities then wake all at once under a low tenant cap | Bounded resident directory, admission queue and restore scratch. Unrelated tenants make progress |
| BM08 | Block the effect sink, stall a peer and exhaust disk quota | No silent loss, unlimited buffering or fresh retry IDs. Bounded errors and recovery after relief |

### Soak and comparison protocol

Start with one million fixed-size turns and 1,000 sleep/wake cycles, followed by a 24-hour steady-load run per claimed profile. These are proposed test sizes. Include a permanently hot actor that never hibernates. Repeat with single-threaded and multithreaded guests. Use equal logical state and bounded key cardinality during plateau measurement. Separately drive monotonically growing keys to explicit quota refusal.

At each drained barrier require zero unowned reservations, no residual turn pins, reconciled bytes by owner and bounded reusable pools. Fail on any limit breach, missed cleanup deadline, unexpected rejection under nominal load, lack of forward progress or growth beyond the predeclared post-warmup tolerance. Deliberately pinned negative cases must remain billed and isolated until release. Check process peaks independently using host enforcement and allocator counters. Capture worker stacks, native buffers, committed pages, RSS, disk, replay bytes, wake p99, throughput and cleanup latency. Inspect runtime thread creation and actual collection events separately. No dedicated guest collector is a narrower claim than no process GC.

Compare equivalent durable acknowledgements and recovery guarantees. Use Temporal for long workflow histories and retried effects, Cloudflare Durable Objects for idle connections and wake, and a local actor baseline for allocator churn. Report service-visible latency, retention cost and failure outcomes only where comparable. Mark inaccessible provider memory metrics unavailable. No comparative results yet.

## Reject false profile claims

Use the [four profile bundles](https://github.com/atto-lang/atto-spec/pull/940) as feature combinations. Record exact compiler, allocator, runtime, adapter, executable and manifest identities with requested and observed guarantees. Repeat after hot upgrades. The [native reference ledger](https://github.com/atto-lang/atto-formal-verification/pull/131) supplies candidate traces for guest fixtures only.

| Case | Adversarial change | Expected decision |
| --- | --- | --- |
| MP01 | Bounded target with a metered host collector | Allow bounded guest accounting where proven. Do not infer process Zero-GC |
| MP02 | Zero-GC target with a growing owned collection and no aggregate cap | Reject promotion to Bounded or Critical |
| MP03 | Omit a transitive adapter summary or use a different artifact at restore | Refuse the strict build or load before dispatch |
| MP04 | Remove a cleanup edge after optimization | Fail the lowered ownership check before shipping the artifact |
| MP05 | Race two admissions after both observe one remaining credit | Exactly one succeeds. Denied worker has no charge. Repeat with reversed actor roles |
| MP06 | Cancel a pinned allocation and race completion | Exactly one retirement. No new credit until final unpin and release |
| MP07 | Replay a stale release after slot reuse, then exhaust its generation | No mutation of the replacement. No wrap to a valid old identifier |
| MP08 | Release and reacquire a pin on the same live allocation, then replay the first unpin | Second pin remains held. Allocation generation alone cannot authorize unpin |
| MP09 | Drain 12 records requiring 3 steps each under a reserved 4-step quantum | At most 9 cleanup rounds under the closed-batch assumptions. An indefinitely blocking adapter disqualifies Critical |
| MP10 | Reconfigure a 64 MiB pool with 40 MiB unavailable to ordinary work | Three 8 MiB peaks fit. Only two 9 MiB overlapping replacements fit. One byte beyond remaining credit fails |

Use a barrier to force MP05 and MP06. Collect the actual ordering and final balances. Do not accept aggregate throughput as evidence of exclusive admission. MP08 mirrors the host reference's two successive pins. Simultaneous multi-reader pins require further testing. Every MP case remains NOT_EXECUTED for Atto guests.
