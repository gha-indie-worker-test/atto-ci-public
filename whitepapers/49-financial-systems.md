---
layout: whitepaper
title: "AttoLang for High-Performance Financial Systems"
permalink: /whitepapers/49-financial-systems.html
description: "Financial correctness requires explicit arithmetic, ordering and auditability before latency optimization."
---

# AttoLang for High-Performance Financial Systems

**Technical Papers · Paper 49 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Financial correctness requires explicit arithmetic, ordering and auditability before latency optimization.

## The AttoLang direction

Model currency and rounding, checked arithmetic, idempotency and transactional ledger updates. Actor ownership can serialize decisions but does not replace durable transaction isolation.

<figure class="wp-figure">
  <img src="/whitepapers/assets/49-financial-systems.svg" alt="Financial state transitions and auditable outcomes: Validated financial command; Authoritative ledger / actor; Durable result and reconciliation. Exact numeric contract; Measure latency without losing integrity." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/49-financial-systems.svg" aria-label="Open full-size SVG diagram for paper 49">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A transfer request debits one account and credits another under a unique operation identity. Independent actor ownership does not make the two updates atomic. The design must use a suitable transaction or explicitly modeled compensation and reconciliation protocol. Monetary arithmetic needs specified precision, rounding and overflow behavior; low latency cannot replace correctness.

## Monetary representation

Financial amounts require precise unit and rounding semantics.

- **Design obligation:** Choose fixed-point or other explicitly specified exact representation where appropriate.
- **Failure mode:** Binary floating-point assumptions can create unexpected rounding differences.
- **Proposed evaluation:** Test smallest units, currency precision and rounding boundaries.


## Checked arithmetic

Balances, prices and quantities may overflow their representation.

- **Design obligation:** Apply explicit arithmetic and conversion contracts.
- **Failure mode:** A wraparound could transform a large positive balance into an invalid value.
- **Proposed evaluation:** Compare boundary cases with an independent exact oracle.


## Ledger invariants

Accounting entries may need conservation and audit constraints.

- **Design obligation:** State the domain invariant and transaction boundary for each operation.
- **Failure mode:** Two individually valid updates can violate a cross-account invariant.
- **Proposed evaluation:** Check balanced and intentionally unbalanced entry sequences.


## Operation identity

Clients may retry after ambiguous completion.

- **Design obligation:** Persist deduplication with committed financial effects.
- **Failure mode:** A retry with a new identity can duplicate a debit.
- **Proposed evaluation:** Lose a reply and retry the same operation across restart.


## Concurrency

Independent account owners can process unrelated work concurrently.

- **Design obligation:** Serialize conflicting operations or use a specified transaction mechanism.
- **Failure mode:** Concurrent withdrawals may both observe the same available balance.
- **Proposed evaluation:** Exercise simultaneous conflicting commands.


## Persistence

Acknowledgement durability must be explicit for financially consequential operations.

- **Design obligation:** Commit required ledger state before promising durable success.
- **Failure mode:** A process crash may otherwise lose acknowledged entries.
- **Proposed evaluation:** Crash around commit and recovery.


## Ordering

Financial event order may depend on account, instrument or exchange rules.

- **Design obligation:** Define the ordering scope and tie-breaking policy.
- **Failure mode:** Arrival order at one worker may differ from authoritative order.
- **Proposed evaluation:** Replay reordered inputs under the stated contract.


## External effects

Payment and market interfaces have independent delivery and failure semantics.

- **Design obligation:** Reconcile ambiguous external outcomes rather than blindly retrying.
- **Failure mode:** A network error may follow a successful external transaction.
- **Proposed evaluation:** Simulate delayed and lost confirmations.


## Latency

Tail latency matters but must be measured under equivalent correctness and durability.

- **Design obligation:** Include queueing, persistence and rejected or late operations in metrics.
- **Failure mode:** A benchmark that disables durable commit is not an equivalent comparison.
- **Proposed evaluation:** Compare configurations with identical outcome guarantees.


## Security and audit

Financial systems require authorized operations and reliable audit evidence.

- **Design obligation:** Restrict capabilities, protect sensitive data and retain appropriate event provenance.
- **Failure mode:** A debug log may expose confidential account information.
- **Proposed evaluation:** Test denied operations and redacted telemetry.


## Operational risk

Dependencies, clock behavior and configuration can affect outcomes.

- **Design obligation:** Define safe degradation, reconciliation and manual escalation policies.
- **Failure mode:** Automated restart may repeat an unresolved financial effect.
- **Proposed evaluation:** Run failure and recovery exercises on representative state.


## Evidence

A language design cannot establish financial-system compliance or production readiness.

- **Design obligation:** Record domain rules, target configuration, executed invariants and independent review.
- **Failure mode:** A favorable throughput result does not certify financial correctness.
- **Proposed evaluation:** Publish scoped evidence and obtain applicable professional assurance.

## Monetary units and ledger invariants

Represent an amount with its currency, scale and specified rounding rules. Integer minor units can represent many fixed-scale amounts exactly, but conversion, multiplication, division and intermediate values still require an explicit contract. Adding amounts from different currencies without a defined conversion is invalid even when their numeric storage types match. Binary floating point is not inherently prohibited, but it cannot silently substitute for a required exact monetary contract.

For an illustrative fee calculation, 25 basis points of 10,001 minor units is the exact rational amount 25.0025 minor units. Rounding toward zero gives 25; rounding upward gives 26. The correct result depends on the reviewed domain rule, not an optimizer's convenience. Compute intermediate products with a sufficiently wide or checked representation and apply the specified rounding at the specified stage. Reordering arithmetic can change a rounded result. Compare with an independent rational or arbitrary-precision oracle at boundaries.

A double-entry journal can require that the signed sum of postings for each currency in a committed transaction is zero, using a defined sign convention. This invariant is necessary for the illustrative transfer model but insufficient to prove every business rule: unauthorized transfers and postings to incorrect accounts may still balance.

## Worked example: atomic transfer and uncertain reply

Assume accounts A and B have 100 and 40 units of the same currency. An authorized transfer T of 30 units must atomically record postings −30 for A and +30 for B under the journal contract, yielding balances 70 and 70. The combined balance remains 140. The transaction must validate available funds, actor authority, operation identity and any applicable holds. A transfer cannot be considered complete if only the debit commits and the credit is not represented by the specified accounting protocol.

If T commits and its response is lost, retrying the same bound identity must reconcile the recorded outcome within the stated deduplication contract. A different amount with the same identity is a conflict. Independent account actors can serialize their own commands, but their local turns do not establish atomic cross-account posting. Use a suitable transaction or an explicitly modeled clearing/escrow protocol with pending obligations; do not describe separate writes as one atomic transfer.

| Boundary | Required evidence |
|---|---|
| Amount conversion | Currency, scale, overflow and rounding fixtures |
| Authorization | Permitted account and operation scope |
| Journal commit | Balanced postings, atomic outcome and durable identity |
| External settlement | Provider acknowledgement or reconciliation evidence |
| Recovery | Replay and restored ledger invariants |
| Performance | Equivalent durability and correctness under offered load |

## Latency and ordered work

Low-latency systems may benefit from preallocated buffers, compact records, actor-local state and partitioned processing, but those optimizations must preserve authoritative ordering and resource bounds. Independent instruments or account domains can sometimes be processed concurrently; two operations on the same protected balance may require serialization. A queue order at one worker is not automatically the authoritative order of a distributed market or payment interface.

For a hypothetical service processing 5,000 commands per second, an offered rate of 7,000 per second for 100 ms generates approximately 200 additional commands of backlog if all work is accepted and rates remain constant. A queue limit or deadline may require explicit rejection. Reporting latency only for accepted fast-path commands hides overload. Record persistence, reconciliation and failure outcomes alongside latency. Compare configurations with equivalent durability and authorized behavior; turning off synchronization to improve a benchmark changes the experiment.

## Proposed formal and integration checks

Model two accounts, bounded amounts, operation identities, authorization and atomic journal commit. Assert per-currency posting conservation, correct available-balance rules, no duplicate effect and rejection of obsolete authority. Mutate away the credit posting, the checked arithmetic guard, payload binding or the authorization check. Require detection by independent obligations, including positive examples that show legitimate transfers remain possible.

Run guest-level tests with a real qualified storage adapter, failure injection around commit and reply, duplicate delivery, delayed external confirmation and exact rounding fixtures across backends. Record numeric profile, persistence configuration, fault assumptions, audit access policy and source revisions. A balanced model does not establish regulatory compliance, market performance or production suitability. See [Paper 18](18-distributed-state.html), [Paper 34](34-safe-arithmetic.html) and [Paper 50](50-embedded-state.html).

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Verify conservation, double-entry invariants, overflow, duplicate events and crash recovery; measure latency separately.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 06](06-type-system-and-static-guarantees.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
