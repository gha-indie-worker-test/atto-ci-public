---
layout: whitepaper
title: "Location-Transparent Actors and Distributed Messaging"
permalink: /whitepapers/20-location-transparent-actors.html
description: "A stable actor reference should not force callers to know a process address. It must not conceal the cost or failure modes of remote messaging."
---

# Location-Transparent Actors and Distributed Messaging

**Technical Papers · Paper 20 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

A stable actor reference should not force callers to know a process address. It must not conceal the cost or failure modes of remote messaging.

## The AttoLang direction

Route by logical identity and activation epoch. Distinguish local moves, remote encoding, timeouts, retries and delivery acknowledgements; never promise exactly-once network delivery by default.

<figure class="wp-figure">
  <img src="/whitepapers/assets/20-location-transparent-actors.svg" alt="Logical addressing and explicit delivery semantics: Logical actor reference; Local or remote router; Current generation. Same domain protocol; Different transport failures." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/20-location-transparent-actors.svg" aria-label="Open full-size SVG diagram for paper 20">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A client sends a reservation command to an actor by logical identity. It might be colocated today and moved to another host tomorrow. The client can retain the command contract, but local mailbox acceptance and remote delivery are not interchangeable promises. A delayed reply after a relocation must be associated with the original operation identity.

## Identity

A logical reference names an actor independently of its current location.

- **Design obligation:** Distinguish identity, route, generation and capability.
- **Failure mode:** Using a process-local pointer as a globally meaningful ID can misroute messages.
- **Proposed evaluation:** Resolve the same identity before and after relocation.


## Local delivery

A local mailbox may transfer ownership of a compatible payload.

- **Design obligation:** Define admission, ordering, closure and ownership on rejection.
- **Failure mode:** A caller may assume admission means completion.
- **Proposed evaluation:** Fill and close a local mailbox while checking payload ownership.


## Remote delivery

A remote path introduces serialization, transport buffers and network failures.

- **Design obligation:** Define a portable payload and separate delivery acknowledgement from business outcome.
- **Failure mode:** A network timeout can occur after a committed command.
- **Proposed evaluation:** Lose replies and reconcile operation outcomes.


## Routing cache

Cached locations can reduce lookup cost but become stale.

- **Design obligation:** Validate generation or return an explicit stale-route result.
- **Failure mode:** A retired actor may accept requests after relocation if fencing is missing.
- **Proposed evaluation:** Send to an old cached route after activation elsewhere.


## Ordering scope

Ordering may be per sender, channel, actor mailbox or durable stream.

- **Design obligation:** Specify the scope; do not promise total order merely from actor identity.
- **Failure mode:** Multiple producers or reconnects may reorder messages.
- **Proposed evaluation:** Use controlled interleavings and reconnects to test ordering.


## Retry

A transport can retry an operation when delivery is uncertain.

- **Design obligation:** Bound attempts and deadlines and use a stable idempotency identity when appropriate.
- **Failure mode:** Retrying an effect with a fresh ID can execute it twice.
- **Proposed evaluation:** Drop acknowledgement and repeat the original identity.


## Serialization

A remote payload must survive independent address spaces and schema versions.

- **Design obligation:** Validate tags, lengths, fields and resource limits before admitting work.
- **Failure mode:** A local object reference may have no valid remote representation.
- **Proposed evaluation:** Reject nonserializable payloads and malformed encodings.


## Backpressure

Local and remote queues can saturate independently.

- **Design obligation:** Propagate capacity signals or explicit rejection rather than unbounded buffering.
- **Failure mode:** A transport retry queue can defeat bounded actor admission.
- **Proposed evaluation:** Saturate receivers and inspect every intermediate queue.


## Capabilities

A route identifies a destination but should not implicitly grant permissions.

- **Design obligation:** Authorize the operation and scope reference use to its trust context.
- **Failure mode:** A leaked reference could otherwise allow unauthorized operations.
- **Proposed evaluation:** Test denied capability and cross-tenant calls.


## Failure domains

Remote hosts can fail or partition independently; colocated actors share some crash risks.

- **Design obligation:** Expose failure classes and avoid treating all errors as ordinary local exceptions.
- **Failure mode:** Transparent retries may hide prolonged unavailability.
- **Proposed evaluation:** Inject local crash, host crash and network partition separately.


## Migration

Relocation preserves logical identity only if authority and state handover are defined.

- **Design obligation:** Fence stale writers and reconcile acknowledged in-flight work.
- **Failure mode:** Two instances may receive traffic during route propagation.
- **Proposed evaluation:** Test old and new generations with delayed delivery.


## Conformance

Location transparency is a contract at the domain interface, not identical performance.

- **Design obligation:** Compare local and remote semantic outcomes under their stated failure models.
- **Failure mode:** A successful local guest does not establish remote messaging.
- **Proposed evaluation:** Record target, transport, schema and failure-history receipts.

## Logical references and observable delivery contracts

A logical actor reference should resolve to a current activation without equating the actor's identity with an address, connection or process identifier. A proposed reference carries a namespace and logical identity, with a separate capability governing allowed operations. A cached route supplies a transport endpoint and activation epoch, but neither proves that the endpoint remains authoritative nor grants an operation that the caller was not authorized to perform.

A message envelope can bind the logical destination, operation identity, schema version, payload digest and applicable routing epoch. A transport sequence number is not a business operation identity: reconnecting may reset a connection sequence while the command remains the same. The protocol must also define how caller and recipient identities are authenticated, how references are revoked, and how capability restrictions survive routing or forwarding. A redirect is routing information, not permission to disclose arbitrary payloads to its destination.

| Observation | What it establishes | What remains unresolved |
|---|---|---|
| Local mailbox admission | Defined ownership and admission outcome | Handler result or durable effect |
| Remote transport receipt | Defined receipt at a transport boundary | Application acceptance or commitment |
| Application acknowledgement | Named processing outcome | Persistence unless explicitly promised |
| Durable command result | Committed outcome under stated fault assumptions | External effects outside that commit |
| Timeout or disconnect | No timely response was observed | Whether the operation committed |

The [pinned compiler/runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#6-actor-mailbox-supervisor-and-channel-abi) distinguishes admission from completion. The local path and remote path can share application-level types without pretending they have the same failure modes. Local sendability does not establish serializability: a borrowed frame reference, local handle or native pointer may have no valid transport encoding. Remote admission needs validated schema and size, a resource charge and a defined result when decoding or authorization fails.

## Worked trace: migration during an outstanding reservation

Assume logical actor Inventory/K is active at epoch 7 on host A. A caller submits reservation operation R with quantity 3. The authoritative store commits R, but the response is lost. The actor is subsequently relocated to host B, acquiring epoch 8. A caller with a stale cached route sends R again to A.

The old activation must not apply another reservation. It may return a stale-route outcome or forward the original authenticated operation under a defined forwarding contract. Host B must reconcile the stable operation identity and bound payload against the committed result. It cannot treat the new connection or new epoch as a new business operation. If the caller sends R with quantity 4, that is an identity/payload conflict, not an ordinary duplicate. A late response must be correlated to R and checked against the expected outcome; it must not be delivered to an unrelated request that reused a connection slot.

A routing cache can reduce lookup traffic, but cache freshness is a performance policy, not the source of write authority. The committing resource must fence epoch 7 after authority changes. Limit redirects and forwarding hops, preserve the original deadline or a documented remaining-budget representation, and bound pending transport work. Monotonic clocks on separate hosts do not necessarily share an origin; a portable deadline protocol must account for clock assumptions rather than compare arbitrary local timestamps.

## Ordering and bounded transport

If the interface promises per-sender order within a session, specify how gaps, reconnects and duplicates are handled. Two independent senders do not acquire a total order merely because their destination is identical. A receiver that buffers out-of-order messages needs a finite gap window and a defined resynchronization or rejection policy. Otherwise a missing earlier message can retain an arbitrarily large later sequence.

For a hypothetical sender with 100 queued messages of 8 KiB each, payload alone occupies 800 KiB. Three separate buffering stages at that limit can retain approximately 2.34 MiB before metadata, reserved capacity and in-service work. A bounded mailbox does not constrain the entire transport pipeline; upstream credits and waiters must also be accounted for. See [Paper 41](41-backpressure.html).

## Verification plan

Model two endpoints, two activation epochs, two operation IDs and a bounded network that can delay, duplicate, reorder or drop messages. Assert stale writes are rejected, a committed operation is not applied twice within the stated deduplication contract, unauthorized redirects do not expand authority, and every admitted payload has a defined disposition. Remove epoch validation, change the operation ID during forwarding and omit the retry-buffer bound as mutation controls.

Then exercise actual guest transports with mixed schemas, malformed and oversized payloads, network partitions, full queues and migration during outstanding requests. Record offered commands, admission, durable results, rejected requests, ambiguous outcomes, route changes and transport cost separately. A successful local fixture does not qualify a distributed adapter. See [Paper 18](18-distributed-state.html) for consistency and [Paper 38](38-actor-orchestration.html) for placement.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test stale routes, moving actors, ordering scope and message rejection under saturation.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 04](04-actor-runtime-and-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
