---
layout: whitepaper
title: "AttoLang and Temporal: Durable Execution"
permalink: /whitepapers/67-vs-temporal.html
description: "Temporal makes long-running workflows durable by recording every decision and replaying deterministic code. Atto's durable actors persist state instead of replaying code. The two fit different problems and can work together."
---

# AttoLang and Temporal: Durable Execution

**Technical Papers · Paper 67 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Temporal solves a narrow problem very well: business processes that must survive crashes and run for days or months. It records each workflow's decisions in an event history and reconstructs the workflow by *replaying* its code against that history. The workflow code must therefore be deterministic. A durable Atto actor instead persists its *state* (snapshots or events) and resumes from that state, so its handlers need not be deterministic. Replay gives Temporal a complete audit trail and makes multi-step orchestration simple. State persistence suits high-frequency, long-lived entities whose histories would grow without bound.

<figure class="wp-figure">
  <img src="/whitepapers/assets/67-vs-temporal.svg" alt="Durable workflows and actor state: Temporal durable workflow execution; AttoLang supervised actor design; Shared long-running business process. Workflow history and activity retries; Actor lifecycle, state and explicit effects." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/67-vs-temporal.svg" aria-label="Open full-size SVG diagram for paper 67">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Temporal works

- **Workflows replay.** A worker runs workflow code. Each step that interacts with the outside world (activity call, timer, signal) is recorded as an event by the Temporal Service. After a crash, any worker rebuilds the workflow's state by re-executing the code and matching each step against the recorded history.
- **Determinism is required.** Workflow code must not read clocks, generate random numbers, do I/O or iterate unordered maps directly. The SDKs provide deterministic replacements, and non-determinism is detected on replay and fails the workflow task.
- **Activities do side effects.** They run with timeouts (schedule-to-close, start-to-close, heartbeat) and a retry policy. By default an activity retries indefinitely with exponential back-off, so activities must be idempotent.
- **Durable timers** can sleep for months without holding resources.
- **Messages.** *Signals* deliver asynchronous input, *queries* read state without changing history, and *updates* change state and return a result.
- **History limits.** A workflow's history is capped at 51,200 events or 50 MB, with warnings at 10,240 events or 10 MB. Long-running workflows use *continue-as-new* to start a fresh history.
- **Code changes** must keep replay working: either branch on a recorded marker (`patched` / `GetVersion`) or use Worker Versioning to pin running workflows to the build they started on.
- **Cancellation** is a request delivered to the workflow, which decides how to clean up, often by running compensating activities.

## Where Atto's design differs

| Question | Temporal | Atto durable actor (design) |
|---|---|---|
| What is persisted | Every decision (event history) | State snapshot and/or domain events ([Paper 19](19-event-sourcing-cqrs.html)) |
| Recovery | Replay workflow code | Load state; resume at the next message |
| Determinism | Required in workflow code | Not required; effects fenced by generation |
| Lifetime | Bounded by history limits; continue-as-new | Unbounded; state size is the limit |
| Latency per step | Round trip to the Temporal Service | In-process message plus a storage write when persisting |
| Code upgrades | Patching or pinned worker versions | Versioned state migration ([Paper 69](69-rapid-actor-deployment.html)) |
| Infrastructure | Temporal Service plus a database | Runtime plus a storage adapter |

## Use them together

These are complementary. A workflow that books a trip across three providers, waits days for approval, and compensates on failure fits Temporal well. A per-account actor handling thousands of balance updates per second does not, because every update would add history events and a service round trip. A reasonable architecture runs high-frequency entities as Atto actors and calls Temporal from them for long-running orchestration (or exposes them as Temporal activities).

## Where Temporal is ahead

Temporal is in wide production use, has SDKs in Go, Java, TypeScript, Python, .NET, PHP and Ruby, a managed cloud service, and a UI to inspect any workflow's full history. Its replay model gives an exact audit trail that state persistence alone does not. Atto has no durable runtime in production.

## A fair test

Implement an order lifecycle (reserve stock, charge card, ship, with compensation on failure) and a per-account ledger that applies 1,000 updates per second.

1. Kill workers mid-step and confirm no step is lost or duplicated externally.
2. Deploy a code change while instances are running and record what breaks.
3. Measure step latency, storage growth per entity per day, and recovery time.

Record Temporal server and SDK versions, persistence store, Atto backend and commit. No results exist yet.

## References

- [Temporal: workflow definition and determinism](https://docs.temporal.io/workflow-definition), [Activities and retry policies](https://docs.temporal.io/encyclopedia/retry-policies)
- [Workflow execution limits](https://docs.temporal.io/workflow-execution/limits), [Continue-As-New](https://docs.temporal.io/workflow-execution/continue-as-new)
- [Worker Versioning](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning)
- Related: [Paper 08](08-durable-actors-and-hot-upgrades.html), [Paper 19](19-event-sourcing-cqrs.html), [Paper 47](47-durable-ai-agents.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
