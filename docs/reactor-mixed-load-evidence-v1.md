# Reactor mixed-load evidence gate (proposal)

Build on [integrated reactor acceptance #659](https://github.com/atto-lang/atto-platform-conformance/issues/659), [cancellation hook #1225](https://github.com/atto-lang/atto-platform-conformance/pull/1225) and [legacy NIO #280](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/issues/280). The delta is mixed-load evidence, not another generic NIO suite.

Scenario IDs:
- RML-01: one socket read remains pending while a second actor returns a known value; deterministic barriers, not timing sleeps.
- RML-02: fill DATA by count and independently by bytes; extra send rejects or waits as declared; supervisor CONTROL still arrives.
- RML-03: enumerate cancel, completion and close schedules; one terminal result, physical pin held until quiescent, no stale generation resume.
- RML-04: CPU loop cooperates while unrelated requests progress; record max observed delay, not a hard RT proof.
- RML-05: slow consumer plus disconnect: bounded retained bytes, no unbounded retry and all credits return after quiescence.
- RML-06: a foreign unknown or conflicting critical-state borrow across suspension fails before executable IR.
- RML-07: instrumented and uninstrumented execution return the same guest result under exporter congestion.
- RML-08: publish READY, hold the actual worker before its guest claim, then request STOP. The old invocation may execute authorized cleanup and retains its physical credits until settlement. In the parallel case, leave an eligible carrier and capacity for an independent actor, then require that actor to finish while the old turn remains held. A late old ticket must fail against both the stopped owner and any successor. If the backend permits replacement before the earlier backing settles, exercise that overlap with separate ownership and quotas.

For RML-08, capture the actor incarnation, logical execution, physical
dispatch release, wait outcome, guest or cleanup claim, and physical
retirement. Use the
[runtime lifecycle and routing contract](https://github.com/atto-lang/atto-spec/blob/main/language/runtime-control-loop-v1.md).
At the supervisor boundary, require exactly one target-domain CONTROL
notice after the child's terminal cleanup and physical retirement. Hold
an independent external I/O owner beyond dispatch release and record
that the old backing remains charged. When admission closes or the
runtime removes the actor from its live registry, verify that the
terminal receipt stays pending. After the exact external owner settles,
verify the backing is reclaimed before observing the terminal receipt.
Check both clean termination and a faulted turn wherever the runtime
reports those outcomes.

A host-only test can qualify the receipt fence. A compiled peer can
qualify progress during the held turn. Full scenario credit needs the
compiled actor, the actual scheduler and the real event and supervision
paths together.

Run the applicable lifecycle checks on general, caller-driven, host-tick
and real-time profiles. Record the resolved carrier, queue and deadline
parameters per profile. A hard-real-time timing receipt additionally
requires the deployment target's bounds and schedulability evidence.
Record whole-guest AOT, guest-owned heap reclamation and measured
managed-host allocation as independent results.

Evidence per scenario: exact compiler commit/tree, fixture blob, target profile, emitted artifact hash, actual commands, exit/assertion results, executed steps and raw logs; record host model, compile-only and executed guest separately. Required targets java (JIT and guest AOT separately), llvm, rs/wasm host, net NativeAOT, forge, cranelift, js; hdl/embedded where contract is applicable. Unsupported must identify profile restriction. Never mark not_executed or host-only passed for guest parity. No performance claims from this manifest.

## Executed RML-08 regressions

- **.NET.** A generated Atto receive awaits a host-supplied loopback TCP `Future<int>` on a single tenant carrier. A peer occupies that carrier while the socket result becomes ready. STOP discards the receive before it can claim the result. The peer then completes a generated receive while the old TCP pin remains charged. The supervisor pump dispatches one `STOPPED` receipt after the host retires the child and the old pin has settled. All 133 CoreCLR suites passed, and the standalone probe passed five NativeAOT runs each on macOS and Linux ARM64. The fixture uses explicit host retirement and covers the one-carrier profile. [Exact source and execution evidence](https://github.com/atto-lang/atto-source.net/pull/1071)
- **Cranelift.** The VM rejects the old actor's TCP readiness claim after STOP, allows a peer to execute the AOT scalar continuation during the retained pin, and makes one reserved terminal record available after the old pin settles. The reused child ID receives a separate record, and old TCP tickets fail against the successor. The linked native probe and the VM admission checks ran on macOS and Linux ARM64. The fixture uses a trusted host for socket dispatch and supervisor redemption. [Exact source and execution evidence](https://github.com/atto-lang/atto-source.cranelift/pull/980)

## Initial executable trace gate
Run `node --test formal/ReactorCreditTrace.test.mjs`. `checkTrace` accepts an already-linearized single-domain trace with consecutive sequence numbers, operation ID/generation, charged bytes and admit/reject/terminal/retire events. The input begins empty and must end drained. Reject represents capacity denial only; other failure reasons and multiple admission domains require a future schema. The oracle checks recorded events, not trace authenticity, completeness, scheduling progress or safe physical retirement itself. Producers must emit retire only after actual quiescence and preserve trace ordering without introducing new synchronization semantics. This is a reference-only gate for portions of RML-02/03/05, not a replacement for R01–R08 or guest receipts.

## Backend regression inventory (2026-12-05; not execution receipts)

The following draft tests are scoped observations of the existing implementation, not interchangeable evidence of complete guest semantics. Exact-head material execution remains required. No new claim of scheduler, compiler, physical resource or performance parity is implied.

| Target | Draft | Exact candidate head | Evidence scope |
|---|---|---|---|
| Java | atto-lang/atto-source.java#3169 | f5df30e940bf9aae29f79bdc5d17cb36e7d6ed45 | host NIO pipe progress / cancellation |
| LLVM | atto-lang/atto-source.llvm#1702 | bc33df6201f185075c611ee4f63f18c70989004a | native host epoll socket progress / retirement |
| Rust | atto-lang/atto-source.rs#1435 | c571a81734e9310ec4dfc116c6070110108ed852 | compiled guest telemetry saturation test |
| Wasm | atto-lang/atto-runtime.wasm#685 | 40bf72ce05d2cd7d105c8be98a89473b5a4ec0b0 | host buffered sink physical drain |
| .NET | atto-lang/atto-source.net#757 | c02e26bccf64a9e204e2878d0fec3ec133594761 | host continuation fence mixed lease |
| Forge | atto-lang/atto-source.forge#784 | 446daa753fbcde232055bf16f06f0c04da9408ec | native fixed backing fence mixed lease |
| Cranelift | atto-lang/atto-source.cranelift#603 | 1b3ff0cd490f941fc0152701119d001ba42ade02 | unsupported helper suspension compiler denial |
| JS | atto-lang/atto-source.js#741 | 822ab96c3a3cf6855aee3ce6d0845f36ae576d36 | host async continuation mixed lease |
| HDL | atto-lang/atto-source.hdl#159 | 4a2fea2d0b59dc2dfebf15065a242085d98f27f4 | experimental two-FIFO RTL simulation candidate |
| Real-time | atto-lang/atto-source.realtime#41 | a6690c39f157ca73591a1ea28ac000167d473c18 | strict closed scalar compiler admission; not WCET |

All are NOT_VERIFIED at this inventory checkpoint. Re-fetch heads and distinguish stale CI from current results; the table is a historical candidate inventory, not an admission manifest. Empty records consume item capacity even when their byte charge is zero; the trace checker now allows nonnegative byte charges. A producer still must report actual physical retirement, not merely cancellation. Hosted socket and actor scenarios do not automatically apply to HDL or the bootstrap real-time profile.

## Candidate v2 trace contract (host-only)
`formal/ReactorCreditTraceV2.mjs` is additive, not a replacement for v1 until producers agree on identity and trace semantics. The schema is `reactor-credit-v2`, empty-start, drained-end, one admission domain, at most 65,536 events. Limits, byte charges, generations and tickets are canonical decimal strings in unsigned 64-bit range; generation and ticket must be positive. A reusable slot cannot have two simultaneous occupants; successful admissions strictly increase that slot's generation and consume the next global ticket. Rejected requests do not consume a ticket. Rejection precedence is closed, busy, generation, exhausted, ticket, items, bytes. Terminal notification preserves both credits; settle requires the exact slot/generation/ticket/charge and explicit quiet=true. Closure is irreversible; settlement remains possible after closure. Zero-byte records still consume an item credit. This proposed schema assumes a complete post-linearization trace and trusted quiescence evidence, not authenticated physical observations. Starting from empty with a bounded transcript cannot reach full-width ticket exhaustion; the complementary #1269 SMT proof covers that boundary. No runtime instrumentation or guest parity is claimed. Local Node 22.16.0 replay: 8 positive, 27 invalid, 300 generated cases. The v1 and retirement suites remain separate obligations.

## Independent admission domains (finite reference)

`node formal/ReactorDomainIndependence.mjs` explores two independent one-slot domains, different byte limits (1 and 2), zero-byte charges and up to two generations per domain. Exhaustive exploration in a JavaScript isolate: 660 reachable states, 14,520 transitions, 96 independent admissions while the peer is closed and retaining credit, 504 conditional drain-rank checks, 3,024 stale-event checks. Three mutants rejected: cross-domain closure, stale generation, early credit release. This assumes independent quotas and trusted physical settlement. Drain rank decreases only when enabled terminal/settlement events actually occur; it does not prove fairness, shared global budgets, OS quiescence or runtime refinement. No guest parity claim. The reference workflow now checks the model blob and exact output. Related RML-02/03/05; reconcile actual domain identities with the runtime before emitting traces.

## Hierarchical DATA budget and reserved CONTROL (finite reference)

Run `node formal/ReactorHierarchicalCredit.mjs`. Three DATA slots are assigned to two domains, with per-domain byte limit 2, shared byte limit 3, shared item limit 2, charges including zero, and two generations per slot. Each domain has one separately pre-reserved supervisor notice for its modeled lifetime. Exhaustive JS isolate results: 50,652 reachable states, 1,823,472 transitions, 50,688 reserved CONTROL transitions while DATA is saturated, 31,680 global-denial checks, 87,696 terminal-retention checks. Mutation controls reject bypassing the global quota, counting only nonterminal DATA, and gating reserved CONTROL on DATA capacity. The proof assumes atomic serialized transitions, authorized pre-reserved CONTROL, and trusted physical settlement. It establishes enabledness, not eventual delivery, queue fairness, dynamic supervisor admission, concurrent implementation linearizability, or guest/OS behavior. This extends independent-domain verification and complements #1269 and #1272; it does not prescribe a new scheduler. Require authenticated actual runtime traces and real guest execution before parity admission.

## Waiter registration, sticky wake and credit commit (bounded reference)

Run `node formal/ReactorWaiterWakeReference.mjs`. Two contenders compete for one permit initially owned by an external holder. Observe, commit, arm, park, release, cancel and close interleave in the abstract serialized model. A commit rechecks epoch and free ownership; registration rechecks availability, closure and epoch; a signal before park remains sticky. The exhaustive JavaScript isolate result is 215 states, 3,010 transitions, 4 stale commit checks, 46 arm-race checks, 46 sticky-wake checks and 24 parked-wake checks. Four negative variants reject blind commit, stale registration, dropped sticky wake and missing release signal. This is a single-permit, single-use-per-contender bounded safety model, not a proof of actual atomic memory ordering, fairness, scheduling or implementation linearizability. Related Java #814 / legacy #1167 and LLVM #769: adopt their actual waiter and lifecycle contracts before runtime trace refinement; do not introduce a second dispatcher. Exact runtime execution remains required.

## Complete concurrent credit history checker (candidate)

`node formal/ReactorCreditHistory.mjs` checks at most eight completed operations from an empty single-domain ledger: admit, terminal, settle and close. It enumerates permissible sequential orders respecting invocation/response precedence, checking exact slot generation/charge, item/byte capacity, closure and explicit quiet witness. A successful result returns a serial witness, and an impossible completed history is distinguished from malformed input. JS isolate execution: 5 hand-authored positive, 7 impossible, 6 malformed, and 1,536 generated two-admission oracle comparisons. The input requires unique logical timestamp points, safe nonnegative integers, trusted operation identity and truthful physical quiescence. No incomplete histories, full-U64 external schema, cross-domain global budget, or unbounded histories are covered. The embedded driver runs on import; use as a standalone reference, not a production adapter. Related actual Forge #704 and Cranelift #606 / .NET #762 history work: map existing operation meanings before using this checker; do not equate distinct continuation and credit protocols. No actual runtime history has been certified by this increment.

## Multi-pool atomic snapshot refinement increment

`node formal/ReactorPoolSnapshotReference.mjs`: one writer reserves/refunds three pools, two observers invoke and complete snapshots. Exhaustive abstract atomic protocol: 41 states, 69 transitions, 4 fully completed states, 14 empty and 8 full snapshot observations. Both split-publication and split-read mutation controls detected. Complementary actual Java #3186 and LLVM #1722 tests execute existing merged ledger classes with a full-width first charge and two other pools, one writer and one concurrent observer, accepting only empty or entire charged vectors. Exact production and test blob checks; local JDK21 mixed/interpreted, GCC and Clang optimized and ASan/UBSan: six executions of 20,000 rounds. Neither abstract model nor stress evidence proves general linearizability, concrete weak memory, fair scheduling, physical allocator retirement or guest behavior. CI on exact combined heads required; no private-source export. Related abstract #1220, #1273 and #1275; keep a single shared contract and do not duplicate ledger implementation.

## Full-width multi-pool history oracle (reference only)

Run `node formal/ReactorMultiPoolHistory.mjs`. Input is a dense JSON history of at most eight completed operations, one live ledger, one to four pools, one to eight receipt slots, canonical unsigned decimal u64 values, unique logical invocation/response points and opaque receipt IDs. Reserve selects at least one pool (selected zero consumes a receipt slot); reclaim requires a trusted physical-reclamation witness; snapshots must equal a possible complete vector. Enumerate linearizations respecting real-time precedence. No receipt ID may be reissued within the modeled ledger lifetime. Independent six-permutation oracle covers 1,728 overlapping two-reservation-and-snapshot cases with zero/absent and UINT64_MAX values; six explicit positives, seven impossible histories and five malformed inputs checked. Model assumes available nonretired generation namespace (ticket exhaustion separately #1275), not arbitrary wrap/exhaustion, incomplete operations, allocator provenance, weak memory, or fairness. Driver executes on import; use as a standalone reference pending production adapters. Forge #800 ports exact public LLVM #1716/#1722 C++ blobs; 8/8 local GCC14.2/Clang17 O0/O2 ASan+UBSan executions, 512 competing rounds and 80,000 snapshot rounds. Rust #1452 and Cranelift #614 use identical independently hosted native/Loom candidate. No guest or allocator integration claim.
