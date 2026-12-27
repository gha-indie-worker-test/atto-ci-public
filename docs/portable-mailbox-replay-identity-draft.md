# Draft portable mailbox replay identity

Status: proposal and bounded host reference only. Not compiler or scheduler conformance.

A runtime-owned logical send identity must identify the originating logical actor, incarnation and send sequence. Bind it to the recipient mailbox identity and incarnation at admission. Local queue identifiers are implementation details: Rust/Cranelift currently preserve reservation serials; LLVM numbers successful publications. Neither raw serial equality nor payload equality establishes cross-backend identity. Local identifiers must be mapped using actual admission/commit events, never guessed from equal payloads or from the expected trace. Rollback must not publish a mapping. A replay adapter must reject unmapped, duplicate, stale or foreign identities and mismatched values before consuming a message. Actor/tenant authority and physical retirement remain independent runtime checks.

The reference explores all partial permutations of three reservations (including omitted/rolled-back reservations), two originating incarnations and two payload values with duplicates. A single receiver/mailbox is implicit in this finite model; cross-mailbox binding, concurrent mapping publication and bounded reclamation need separate implementation proofs. The model establishes equivalence of admission predicates under a correctly constructed mapping, not the correctness of any real runtime mapping implementation.

Expected result: 32 schedules, 396 receipt checks, 66 matches, 330 denials. Raw serial comparison differs in 44 deliveries; payload-only comparison incorrectly aliases 44 cases; dropping incarnation admits 66 stale cases.

Related: atto-source.rs #2030, atto-source.cranelift #1015, atto-source.llvm #2279 and #2280. No backend execution parity claim.

## Receiver-scope negative controls

The supplemental `formal/portable-mailbox-replay-scopes.mjs` reference covers two senders, two sender incarnations, two send sequences, two receivers and two receiver incarnations, with deliberately identical payloads. Physical serials are reused across receiver scopes. It compares all 1,024 candidate/committed pairs (32 matches, 992 denials), rejects 32 changed payloads and 32 unmapped serial probes, and demonstrates 32 false admissions for each of five omitted identity fields. The model assumes correctly constructed mappings; it does not prove physical concurrent publication, authorization or any guest-runtime adapter.

## Publication lifecycle model

`formal/portable-mailbox-replay-publication.mjs` explores reserve, commit, rollback, FIFO delivery and receiver restart for one receiver, two generations, at most three lifetime IDs and two active slots. It explicitly tracks the publication-order mapping and checks conservation of IDs, scope fencing, FIFO ordering, and exact rejection stutter. Results: {"states":206,"edges":4120,"stutters":3736,"commits":85,"deliveries":85,"restarts":84,"rollbacks":85,"negativeControls":["publish-at-reserve","commit-without-mapping","retain-on-restart","stale-generation-dequeue","rollback-publishes","dequeue-retains-mapping"]}. Six negative controls must fail. This serialized reference does not prove real concurrent mapping publication, bounded memory reclamation or compiler guest execution.

## Split observation and dequeue fencing

`formal/portable-mailbox-split-claim.mjs` interleaves two workers' head observations, consume attempts and cancellation with admissions and receiver restart. The reference rechecks generation, head and revision at atomic consume; a denied claim must not dequeue or publish a receipt. Revision also fences intervening admissions conservatively. Bounded to two admissions per incarnation, two incarnations, two workers, and a sequentially consistent atomic transition model. Executed reference: 482 states, 3,856 transitions, 778 consume denials, 116 stale-scope and 62 stale-revision probes, 186 successful consume edges, four rejected mutants. This is not a weak-memory or production linearizability proof; actual scheduler authority, sender identity issuance, reclamation and ABA-resistant revision bounds remain outstanding.

## Certified sender-prefix reclamation (proposal)

An authenticated per-sender-incarnation and receiver-scope seal through sequence W promises that no new admission at or below W is legal. It does not imply physical retirement or authorize dropping live reservations, committed entries, or outstanding completion receipts. Keep the maximum certified prefix per stream, retain tombstones above it, and preserve live mappings until their ordinary retirement. This permits out-of-order admissions above the frontier, unlike a simple maximum-seen sequence. Unauthenticated or non-increasing seals stutter. The host runtime must independently prove issuer authentication, non-reuse, generation fencing, and bounded stream cardinality; absent that evidence the existing fail-closed lifetime ledger remains required.

The finite refinement model compares a full history plus prefix against a compressed history with only tombstones above that prefix. Two streams, three sequences each, two active slots, arbitrary admission/commit/rollback/delivery/seal interleavings. Results: {"states":26368,"edges":949248,"denied":805632,"reserves":9216,"deliveries":18432,"sealLive":61056,"reclaimedTombstonesAcrossEdges":84480,"mutants":["clear-all","cross-stream-seal","drop-live","ignore-prefix","untrusted-seal"]}. No production reclamation is enabled by this model, and authenticated seal issuance is an assumption, not a proved implementation property.

## Symbolic prefix induction

`formal/portable-mailbox-replay-prefix-induction.smt2` checks pointwise full-history/compact-history equivalence for an arbitrary positive mathematical integer sequence. Nine UNSAT obligations cover equivalence, reserve preservation, monotone certified seal, denial preservation and live-history conservation; six SAT controls exhibit invalid alternatives. This lifts the finite sequence bound only for the abstract ledger relation, not for actual authenticated seal issuance, bounded memory, concurrent queues, finite machine arithmetic or runtime implementation. Run `bash formal/check-portable-mailbox-replay-prefix-induction.sh` with Z3. No production behavior changes.

## Serialized preloaded scheduler gate

The host drain adapter owns its mailboxes, derives a canonical enabled set from actual committed FIFO heads, and compares complete recorded set, ordinal, selected identity and payload before dispatch. A divergence is sticky. Completion requires the exact step count and no queued or reserved work; this does not mean handler completion or guest execution. The finite model uses two mailboxes, at most two committed records per mailbox, one pending flag, step limits 0..4, equal payloads, and malformed set/order/selection/ordinal/value probes. It checks independent transition and conservation predicates and mutation controls. Results: {"states":679,"edges":258699,"denials":125231,"dispatch":480,"finished":19,"terminal":132969,"mutants":["advance-on-denial","fallback-choice","ignore-enabled","ignore-ordinal","ignore-reserved","ignore-value","prefix-finish","unsticky"]}. No production scheduler, fairness or weak-memory refinement claim.
