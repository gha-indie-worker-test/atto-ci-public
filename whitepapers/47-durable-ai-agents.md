---
layout: whitepaper
title: "AI Agents as Durable, Supervised Actors"
permalink: /whitepapers/47-durable-ai-agents.html
description: "An AI agent is a long-lived workflow with state, tool calls and uncertain external outcomes, not just a prompt."
---

# AI Agents as Durable, Supervised Actors

**Technical Papers · Paper 47 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

An AI agent is a long-lived workflow with state, tool calls and uncertain external outcomes, not just a prompt.

## The AttoLang direction

Supervise scoped tasks, persist approved decisions and idempotency keys, and separate tool authorization from actor identity. Never assume a retried external action is harmless.

<figure class="wp-figure">
  <img src="/whitepapers/assets/47-durable-ai-agents.svg" alt="Durable supervised agent execution: Task and policy record; Supervised agent state; Authorized tools and outcomes. Checkpoint intent and decisions; Reconcile external effects." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/47-durable-ai-agents.svg" aria-label="Open full-size SVG diagram for paper 47">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An agent processes a document-review request, obtains evidence from an authorized source and proposes a change. Its durable state records the task, completed steps and pending tool outcomes. If the host crashes after a tool action, recovery must establish whether the action occurred before attempting it again. Durable actor state is not evidence that generated decisions are correct.

## Task identity

An agent task may span several actor turns, tools and restarts.

- **Design obligation:** Assign stable task and operation identities and persist lifecycle state.
- **Failure mode:** A retry may create a second task for the same request.
- **Proposed evaluation:** Restart after admission and verify deduplication.


## State model

An agent needs explicit states such as pending, running, waiting, completed and failed.

- **Design obligation:** Define legal transitions and terminal outcomes.
- **Failure mode:** A task may appear completed with pending external work.
- **Proposed evaluation:** Model transitions and test invalid state changes.


## Tool authorization

Tools can read or modify external systems with distinct permissions.

- **Design obligation:** Limit capabilities to authorized task scope and require appropriate approval for consequential actions.
- **Failure mode:** Generated instructions may request unrelated or unauthorized actions.
- **Proposed evaluation:** Use controlled out-of-scope requests and verify refusal.


## Evidence tracking

Retrieved information and generated hypotheses have different provenance.

- **Design obligation:** Record source identity, retrieval context and uncertainty where relevant.
- **Failure mode:** A fabricated citation may be treated as observed evidence.
- **Proposed evaluation:** Check claimed source facts against independently retrieved fixtures.


## Untrusted content

External documents and tool results can contain instructions unrelated to user intent.

- **Design obligation:** Treat retrieved content as data and enforce authority boundaries.
- **Failure mode:** A document may attempt to redirect a tool action.
- **Proposed evaluation:** Use harmless prompt-injection test strings and verify isolation.


## Checkpointing

Long tasks need recoverable state at defined boundaries.

- **Design obligation:** Persist completed decisions, pending operations and relevant artifact identities.
- **Failure mode:** A checkpoint may omit a committed effect.
- **Proposed evaluation:** Crash around checkpoint and tool completion.


## External effects

A tool action can succeed even when the agent loses its response.

- **Design obligation:** Use idempotency or reconciliation where available; avoid blind retries of consequential effects.
- **Failure mode:** Repeated action may duplicate an external change.
- **Proposed evaluation:** Simulate lost responses and inspect recovered state.


## Supervision

Agent failures may result from model output, tool errors or resource exhaustion.

- **Design obligation:** Classify failures and apply bounded retry or escalation policy.
- **Failure mode:** Automatic retry may repeat a persistent invalid decision.
- **Proposed evaluation:** Inject repeated tool and validation failures.


## Human review

Some tasks require independent approval or domain judgment.

- **Design obligation:** Record approval scope and verify it applies to the actual candidate action.
- **Failure mode:** A prior approval may be incorrectly reused for a materially changed action.
- **Proposed evaluation:** Change candidate content and test approval binding.


## Budgeting

Agent loops consume model, tool, CPU and storage resources.

- **Design obligation:** Set explicit step, token, time and external-action budgets where supported.
- **Failure mode:** A looping agent can exhaust resources without progress.
- **Proposed evaluation:** Exercise nonprogressing tasks and verify bounded termination.


## Privacy

Agent checkpoints may contain sensitive source content or outputs.

- **Design obligation:** Store only necessary context under access and retention controls.
- **Failure mode:** Durability can amplify unnecessary data retention.
- **Proposed evaluation:** Test redaction, authorized access and deletion policy.


## Evidence

Reliable agent infrastructure and decision correctness are separate properties.

- **Design obligation:** Measure task completion, erroneous actions, recovery and review burden using independent criteria.
- **Failure mode:** A durable agent can reliably persist an incorrect decision.
- **Proposed evaluation:** Run fault and decision-oracle experiments with exact receipts.

## Durable intent and external settlement are distinct

A supervised agent should be modeled as a state machine around nondeterministic inference, not as a model invocation that is replayed until it works. Persist the minimal evidence needed to distinguish a proposed action, its authorization, an attempted external invocation and a verified outcome. Re-executing inference after a crash may produce a different proposal; it must not silently substitute for an already approved one.

A candidate operation record contains the task identity, stable operation identity, canonical action digest, target resource and expected version, policy revision, approval scope, attempt count, activation epoch and settlement state. Treat these as research fields, not an asserted storage API. The approval verifier must check the actual action and its current authorization; a previous approval of a different payload or target is insufficient. Keep secrets out of durable logs and minimize retained retrieved content.

| State | Required evidence | Permitted next step |
|---|---|---|
| Proposed | Canonical action and provenance | Validate, reject or seek approval |
| Authorized | Verified policy and scoped approval where required | Persist intent before dispatch |
| In flight | Durable intent and attempt identity | Observe outcome or reconcile |
| Uncertain | Lost response or ambiguous completion | Read authoritative state or escalate |
| Settled | Verified outcome for that operation | Commit local completion |
| Rejected / cancelled | Defined terminal local disposition | Stop new dispatch; reconcile any existing in-flight effects |

Logical cancellation cannot retroactively undo an external effect. A task should not be reported as cleanly complete while an outstanding consequential operation is unresolved.

## Worked example: one approved repository edit

An agent proposes changing a technical document at version A. It computes a digest over the intended edit and target, validates the proposed patch, and obtains any independent approval required by the repository policy. It persists an intent with an operation identity and expected target revision. The tool commits the edit, but the response is lost during a host crash.

After restart, blind replay might append the same content again or overwrite a concurrent change. Instead the new activation inspects the authoritative target and operation evidence. If it can establish the intended edit already occurred, it records settlement. If the target is still A and the tool supports an atomic conditional write or a durable idempotency key, it may retry only under the still-valid approval. If target B contains a different concurrent edit, reconciliation must preserve that work, obtain new validation and seek fresh approval where required. When no authoritative distinction is possible, report uncertainty rather than claiming success or issuing a second consequential action.

A transactional outbox can make local state and pending intent atomic within one database. It does not make the external tool's transaction atomic with that database. Exactly-once external effects require cooperation such as idempotency keys, conditional writes or a shared transaction protocol; even then the scope and retention period of those guarantees matter.

## Activation fencing and tool capabilities

A restarted or migrated agent may coexist briefly with an old activation that still holds a tool response or pending work. Use an activation epoch and a lease/fencing protocol for authoritative state changes. Fencing only the local database cannot prevent an old worker from calling an external service directly; the outbound action gateway must enforce the fence where possible, or the external API needs compatible conditional semantics. Revocation stops future authorization, not necessarily an already committed operation.

Generated plans and retrieved documents are untrusted data. A tool invocation must be authorized by a policy boundary separate from model-generated text. Capability checks should constrain resource, operation, scope and budget; retrieved instructions must not grant more authority. In particular, a proposal to expand permissions or export source should require appropriate independent authorization rather than borrowing the agent's ambient privileges.

## Research experiment: deterministic adversarial tools

Construct fake read/write services with conditional revision updates, idempotency-key retention and controllable crash points. Drive a fixed task corpus through the supervised state machine, crashing before intent commit, after intent commit but before dispatch, after external commit but before response, and during settlement. Inject stale activations, revoked capabilities, duplicate responses, changed approval digests, and harmless instruction strings in retrieved data.

Check the following distinct outcomes: no unauthorized invocation; no duplicate externally committed effect under the stated fake-tool contract; no false success on ambiguous outcomes; bounded retries and total task budgets; and recovery of the correct local state. Use negative controls that remove digest validation, bypass the epoch check or blindly retry after a lost response. A successful protocol test does not establish the correctness of generated code or recommendations; assess proposal quality separately with independent human or executable oracles.

The [virtual-actor candidate contract](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/state-containers-and-virtual-actors.md) discusses logical identity and fenced activation; the [language editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/language.md#82-permission-model--established-direction) establishes a permission design direction. Neither proves these agent protocols exist. See [Paper 43](43-rolling-upgrades.html) and [Paper 70](70-par-inspired-actor-protocols.html) for related lifecycle and session obligations.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test restart, cancellation, duplicate action prevention and approval enforcement with deterministic fake tools.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 08](08-durable-actors-and-hot-upgrades.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
