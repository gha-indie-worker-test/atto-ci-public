# Ready policy alias and rate refinement obligations

Status: TARGET; host bounded exploration is not compiler/runtime certification.

Let D be an immutable descriptor after resolving the sealed intrinsic schema,
formal identities, constant values, units and defaults. Alias expansion is
finite (bounded depth and cycle rejection). Induct on the number of alias
edges: an inline descriptor is the base case; an alias edge changes only
provenance, and delegates to the same normalization operation. Thus aliases
and inline forms with equal resolved formals produce equal D. Given equal D,
initial independent state and equal input/clock/arbitration traces, induction
over commit transitions gives equal observable policy behavior. This
argument assumes correct frontend resolution and runtime refinement; it
does not prove either implementation.

For a burst bucket with period P, rate R and capacity K=B*P, let credit c
satisfy 0 <= c <= K. At monotonic time t, delta=t-last >=0. Compute
a=min(K,c+R*delta). If a>=P and all other eligibility checks pass, commit
c'=a-P. Then 0<=c'<=K. A losing or cancelled attempt leaves c,last and
history unchanged. Time elapse can be represented lazily because saturation
and nonnegative addition compose under min(K,...). Overflow-safe refinement:
if delta >= ceil((K-c)/R), a=K; otherwise R*delta < K-c and the product
and sum fit the representable K. Compute ceil(x/R) as x/R plus a checked
one when x mod R is nonzero, never (x+R-1)/R.

For any interval [u,v], the credit present before u is at most K; refill
during the interval contributes at most R*(v-u), and saturation only
discards credit. Each successful commit consumes P. Therefore N*P <=
K + R*(v-u) for commits in the closed interval. Independently, immediately
before a successful commit at t, remove history timestamps <=t-P; require
history length < R. Appending t yields at most R in (t-P,t]. Between
commits this count cannot increase. Combining both checks preserves both
bounds. At an exact boundary several slots can expire simultaneously; a
full burst may then commit immediately if both constraints allow.

Policy eligibility alone is not an ownership transfer or a winner. These
arguments rely on one authoritative commit linearization point shared with
reservation validation, actor generation and cancellation. Two invocations
reading an old snapshot can violate the bound; a real implementation must
serialize/atomically validate and update policy plus channel state, reject
stale versions, and prove physical retirement independently. No liveness,
fairness or concurrent runtime proof is claimed. The BigInt reference oracle
is a bounded check of a mathematical transition system only.

## Transactional buffered read profile

The [three-endpoint combination SMT model](combination-read-v1.smt2) establishes exact quorum, inert misses, nonnegative queue/credit, one group-level policy charge and source-order choice under serialized admission. Local libz3 returned four UNSAT negated safety checks and two SAT mutation witnesses; committed proof blob fe3a2bcd011bb716b49402906d4fb9d0466a2e4a matches the executed file. This is not a proof of arbitrary concurrent scheduling.

JS #1239 and LLVM #2386 implement a trusted immediate buffered-read profile (arity 2..64). Both preflight distinct endpoint identities; capture every selected notification batch before consuming any payload; choose the first N ready endpoints in lexical order; charge the private activation once and publish only after the group commits. Native acquires all channel state locks in stable identity order before inspecting queues. The JS sandbox exercised 98304 traces and 491520 transitions; native GCC and Clang ASan+UBSan each executed the same trace corpus plus 128 reversed-source-order concurrent group races. Exact native source/test blobs match the compiled files. These results do not establish suspension, actor cancellation/STOP, cross-worker domains, guest lowering, or arbitrary callback-copy safety. Rate-blocked immediate probes return miss before checking terminal endpoint exhaustion; a suspending coordinator must independently prove prompt exhaustion and wake delivery. Inner quorum selection is lexical, not a new implicit FAIR policy.

The [preparation and lock-rank SMT model](combination-prepare-lock-v1.smt2) returned four UNSAT safety checks and two SAT mutant witnesses with local libz3 (exact blob c455e45ac445e72dc714887af36571d7205c054b). In the abstract serialized model, failed snapshots are inert, post-commit notification failures do not refund consumed data, and strict global rank excludes two- and three-edge lock cycles. General finite rank-cycle exclusion follows by transitivity and irreflexivity. This assumes all lock acquisition follows the same order and no arbitrary callback acquires locks while snapshots are copied; it is not a C++ memory-model or whole-runtime deadlock proof. LLVM #2386 additionally injects a throwing callback copy on the second endpoint after the first snapshot, and GCC/Clang ASan+UBSan both pass the full corpus and the retry/credit-preservation check (test blob 7d8028f051ccea4f7ff020c932fe8bee3e9b74bc). TSan timed out; no TSan pass claim. JVM #3835 adds buffered-only combination admission under the existing channel coordinator; actual Maven execution pending. Exceptional closed-empty JVM endpoints fail before mutation in this profile. Arbitrary native callback copy/destructor reentry while holding channel locks remains a separate hardening obligation.

### Callback target publication fence (native follow-up)

LLVM #2389 changes native callback ownership: preparation snapshots immutable shared notification handles without arbitrary target copying. Actual target copying and invocation occur during publication; the winning target is retained by the deferred notification batch and a cancelled target is released outside the channel mutex. Consequently, target-copy failure is now a post-commit notification failure (the failed subscription retires), not a precommit abort; the earlier throwing-copy test in #2386 describes the historical implementation. Actual allocation/admission failures during preparation must remain inert. Trusted callbacks must support concurrent copy construction, and callers must dispatch or retire batches outside their own arbiter/channel locks. The exact new header and directed regression blobs passed GCC/Clang ASan+UBSan; both combination and immediate read corpora passed under both compilers. The [bounded callback-fence model](../tests/channel-callback-fence-v1.test.mjs) explored 74 states and 592 transitions to closure in the JS execution sandbox; all three mutants (target copying under own lock, dropping last target reference under own lock, stale registration retirement) produced counterexamples. This is a single-owner abstract lifecycle check, not a C++ memory-model or arbitrary-caller-lock proof. Legacy native channel suite and TSan are not yet qualified.

.NET #1180 ports the bounded combination probe onto its existing channel substrate, with unique checked monotonic lock ranks, one private policy charge under all channel locks and post-lock notifications. Managed and NativeAOT execution remain pending.

### Suspended buffered combination owner profile

JS #1247 composes the existing PolicyCombinationProbe, PolicyTimer, SelectContinuationFence and channel subscriptions. Each pending round retains advisory registrations only. The owner claims a generation-bound execution lease before committing, reissues a ticket after a miss, and releases all registrations on cancellation/terminal outcomes. STOP before commit prevents consumption; STOP during postcommit publication cannot undo the group and cannot retire the physical lease until owner execution returns. External fence invalidation requires owner teardown (pump or cancel); the adapter does not itself enqueue production actor continuations. Prompt endpoint exhaustion precedes rate-timer waiting. The [bounded STOP model](../tests/combination-stop-fence-v1.test.mjs) reached closure at 4081 states and 53053 transitions in the JS sandbox; all four mutants (stale wake, post-STOP commit, partial consumption, early lease release) produced counterexamples. The actual host driver passed seven directed scenarios and 65536 traces / 327680 transitions in the JS sandbox. Alternate runner usa-acc/usa-acc-e2e run 49416916313 also fetched public exact head cc8410f156304e3ccc32362e6241a71035fbe75c/tree 44ab299d97067efd21f704a925decd456756ce93 without credentials, verified Git integrity and ran the actual Node module test (2348 tree entries, Node 24.22.3). The same run executed the native legacy channel regression with GCC ASan/UBSan at public head 43edc5b48ba53896a48a8fd607592bbd356eb702/tree 0b1545e1ed124e904b3254af4168d50af624c8aa (6074 tree entries). This is a public-source diagnostic, not a private source mirror or on-source CI status; connector REST runner identity omitted despite runner name and successful steps in logs. No guest or arbitrary concurrent scheduler/liveness proof.

### Ranked-channel STOP gate (.NET host follow-up)

.NET #1184 uses the existing SelectContinuationFence physical lease and existing ranked buffered channel coordinator. A producer only marks the captured round dirty; the trusted owner claims the ticket and revalidates commit authority under the fence gate while all ranked channel locks are held. STOP and mutation serialize on the same fence gate; no method of the fence may acquire channel locks, and all notifications publish after release. Deadline tokens are opaque advisory identities delivered by the scheduler/host; no physical timer is owned by this adapter. A miss returns the physical execution lease before re-registering; STOP does not prematurely release an execution lease. Owner teardown is still required after external invalidation. The [two-owner ranked STOP model](../tests/combination-ranked-stop-v1.test.mjs) reached closure at 780 states and 18720 transitions in the JS sandbox; ignoring STOP, partial consumption and early lease retirement each yielded a counterexample. The model assumes the abstract lock discipline and finite one-credit domain; it is not a .NET memory-model or liveness proof.

Actual public alternate-runner diagnostic usa-acc/usa-acc-e2e run 49418537642 verified .NET head 3c6171d52c22ceabdd40db03da523af1a3957c73/tree ae276fd9b660c2e6406e8df35f3e6f1d038e9f02 by credential-free detached fetch and git fsck. Managed and published Linux NativeAOT wait hosts each passed 65536 traces/327680 transitions, managed immediate combination passed 98304 traces/491520 transitions/128 races, and existing linked allocation probe built. Subsequent direct STOP-race regression head 467f973cfcee7ac30d200dc9be1bf693918ce2e5 has a separate diagnostic in progress at documentation time. The native callback-fence job of run 49418537642 likewise verified public head 860f76c0d885686b6f7e7cccc7622877cf50ad44/tree cf564cbed52ef6aab017edd4610f9f0da81227f7 and GCC/Clang ASan+UBSan both passed four actual host executables (callback fence, legacy channel, immediate read, combination). The subsequent native CMake reconciliation is a distinct head. These are public-source diagnostics, not private mirrors or on-source merge statuses. Windows, full guest compiler and TSan remain unverified.
