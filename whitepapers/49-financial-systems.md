---
layout: whitepaper
title: "AttoLang for High-Performance Financial Systems"
permalink: /whitepapers/49-financial-systems.html
description: "Financial correctness requires explicit arithmetic, ordering and auditability before latency optimization."
---

# AttoLang for High-Performance Financial Systems

**Technical Papers · Paper 49 · Version 0.5 · 12 December 2026**  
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

## How financial systems are built in practice

- **Single-threaded business logic.** The LMAX exchange processed about 6 million orders per second on one thread per business-logic processor, with input journalled and replicated before processing (Martin Fowler, *The LMAX Architecture*, 2011). The Disruptor ring buffer it uses avoids locks between stages. This is the same one-writer-per-state model as an actor.
- **Ordered, recoverable messaging.** The FIX protocol numbers every message in a session. A gap triggers a resend request, and sessions are reset only by agreement. Exchanges and brokers keep sequence numbers durable across restarts.
- **Decimal money.** Binary floating point cannot represent 0.10 exactly. Ledgers use integer minor units or decimal types (Java `BigDecimal`, .NET `decimal`, IEEE 754-2008 decimal formats) with a stated rounding rule, often round-half-even (banker's rounding).
- **Double-entry ledgers.** Every transfer debits one account and credits another by the same amount, so the total is always zero. TigerBeetle builds this invariant into the database, with two-phase (pending and posted) transfers and fixed-size records.
- **Clock rules.** MiFID II (RTS 25) requires high-frequency trading venues and firms to keep clocks within 100 µs of UTC, with timestamps at 1 µs granularity.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Monetary representation | Choose fixed-point or other explicitly specified exact representation where appropriate. | Binary floating-point assumptions can create unexpected rounding differences. | Test smallest units, currency precision and rounding boundaries. |
| Checked arithmetic | Apply explicit arithmetic and conversion contracts. | A wraparound could transform a large positive balance into an invalid value. | Compare boundary cases with an independent exact oracle. |
| Ledger invariants | State the domain invariant and transaction boundary for each operation. | Two individually valid updates can violate a cross-account invariant. | Check balanced and intentionally unbalanced entry sequences. |
| Operation identity | Persist deduplication with committed financial effects. | A retry with a new identity can duplicate a debit. | Lose a reply and retry the same operation across restart. |
| Concurrency | Serialize conflicting operations or use a specified transaction mechanism. | Concurrent withdrawals may both observe the same available balance. | Exercise simultaneous conflicting commands. |
| Persistence | Commit required ledger state before promising durable success. | A process crash may otherwise lose acknowledged entries. | Crash around commit and recovery. |
| Ordering | Define the ordering scope and tie-breaking policy. | Arrival order at one worker may differ from authoritative order. | Replay reordered inputs under the stated contract. |
| External effects | Reconcile ambiguous external outcomes rather than blindly retrying. | A network error may follow a successful external transaction. | Simulate delayed and lost confirmations. |
| Latency | Include queueing, persistence and rejected or late operations in metrics. | A benchmark that disables durable commit is not an equivalent comparison. | Compare configurations with identical outcome guarantees. |
| Security and audit | Restrict capabilities, protect sensitive data and retain appropriate event provenance. | A debug log may expose confidential account information. | Test denied operations and redacted telemetry. |
| Operational risk | Define safe degradation, reconciliation and manual escalation policies. | Automated restart may repeat an unresolved financial effect. | Run failure and recovery exercises on representative state. |
| Evidence | Record domain rules, target configuration, executed invariants and independent review. | A favorable throughput result does not certify financial correctness. | Publish scoped evidence and obtain applicable professional assurance. |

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

## Evidence status

Verify conservation, double-entry invariants, overflow, duplicate events and crash recovery; measure latency separately. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 06](06-type-system-and-static-guarantees.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

