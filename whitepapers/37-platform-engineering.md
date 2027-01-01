---
layout: whitepaper
title: "AttoLang for Platform Engineers, SREs and DevOps"
permalink: /whitepapers/37-platform-engineering.html
description: "Operational simplicity can be a language and runtime concern rather than a pile of external coordination services."
---

# AttoLang for Platform Engineers, SREs and DevOps

**Technical Papers · Paper 37 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Operational simplicity can be a language and runtime concern rather than a pile of external coordination services.

## The AttoLang direction

Expose actor lifecycle, bounded queues, restart reasons, memory budgets and control-plane commands. Keep deployment, host isolation, secrets and network policy explicit.

<figure class="wp-figure">
  <img src="/whitepapers/assets/37-platform-engineering.svg" alt="Actor-level operations and service objectives: Deployment intent; Actor runtime and hosts; Telemetry and policy. Resource and reliability budgets; Measured service outcomes." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/37-platform-engineering.svg" aria-label="Open full-size SVG diagram for paper 37">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A platform team operates a fleet containing a low-latency request actor, a batch processor and a tenant-specific background task. Each has different resource and availability requirements. Deployment and orchestration policies need to distinguish these workloads rather than treating all actors as identical processes. The infrastructure remains responsible for OS, network and storage isolation.

## What platform teams already rely on

- **Error budgets.** Google's SRE practice sets an availability objective, such as 99.9%, and treats the remainder (about 43 minutes a month) as a budget. Releases slow down when the budget is spent.
- **DORA metrics** measure delivery performance with deployment frequency, lead time for changes, change failure rate and time to restore service.
- **OpenTelemetry** is the vendor-neutral standard for traces, metrics and logs, with the OTLP wire protocol and semantic conventions for attribute names.
- **Internal developer portals** such as Backstage (CNCF) keep a catalogue of services, owners and runbooks.
- **Live introspection on the BEAM.** Erlang operators attach a remote shell to a running node and inspect processes with tools such as `recon` and `observer`. This is the closest precedent for asking a running Atto process about its actors.

Atto's contribution for platform teams is to make the actor, not the process, the unit that is deployed, observed and charged ([Papers 38](38-actor-orchestration.html), [39](39-actor-observability.html) and [42](42-resource-accounting.html)).

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Operational unit | Expose actor identity and generation alongside process and machine identity. | Process health can hide actor-specific failure. | Compare process and actor readiness during a controlled fault. |
| Service objectives | Define valid offered requests, terminal outcomes and deadline thresholds. | A system can report high uptime while rejecting many requests. | Measure outcome-based service levels under saturation. |
| Resource budgets | Set limits and expose consumption per actor or tenant where supported. | One actor can consume shared resources and degrade peers. | Apply skewed load and inspect isolation and rejection. |
| Deployment policy | Pin revisions and use cohort rollout, canary criteria and rollback conditions. | A successful build may still be incompatible with stored state. | Attempt incompatible activation in a test environment. |
| Capacity planning | Size workers from measured service rates and utilization rather than actor count alone. | Many idle actors can coexist while one hot actor saturates a core. | Compare uniform and skewed key distributions. |
| Observability | Use bounded cardinality, correlation context and redacted payloads. | Unbounded actor IDs in metric labels can overload telemetry. | Stress metric cardinality and inspect dropped observations. |
| Security responsibility | Define process trust boundaries, credentials and permitted host capabilities. | A privileged native extension can bypass language-level isolation. | Run denial and cross-tenant access tests. |
| Incident handling | Provide quarantine, bounded restart and explicit manual escalation. | Automatic restart may repeat an irreversible effect. | Simulate a failing actor with ambiguous external completion. |
| Dependency management | Apply timeout, retry budgets and recovery contracts at each boundary. | Unlimited retries can amplify dependency outages. | Inject downstream slowdown and measure cascading effects. |
| Delivery pipeline | Retain immutable digests, target receipts and approved release evidence. | A green PR test can be mistaken for a successful live deployment. | Compare deployed artifact identity and guest-level checks. |
| Runbooks | Name signals, owner, decision thresholds and safe rollback conditions. | A vague restart instruction may lose needed forensic context. | Rehearse incident response on representative staging state. |
| Evidence | Record actual deployment topology, SLO windows and failure-injection results. | A single benchmark cannot establish operational readiness. | Publish limitations and per-target validation status. |

## Operational contracts at three levels

A useful platform separates host infrastructure, runtime scheduling and application authority. Host tooling manages process placement, OS isolation, filesystem and network policy, secret delivery and resource ceilings. An actor runtime may manage mailbox admission, execution contexts, supervision and local lifecycle. Domain code owns business invariants and determines whether retry, compensation or reconciliation is legal. An operator should not have to infer one level's guarantee from another level's health indicator.

| Operational signal | Intended question | Inadequate substitute |
|---|---|---|
| Host liveness | Is the process reachable? | Proof of successful business operations |
| Actor readiness | Can this activation safely accept its protocol? | A loaded executable alone |
| Resource saturation | Which budget constrains progress? | Actor count |
| Durable outcome | Did the named operation commit? | Transport acknowledgement |
| Release identity | Which reviewed artifact is running? | Branch name or successful PR check |

Administrative actions should be capability scoped and auditable. A logical actor reference should not implicitly permit stopping or upgrading it. A control-plane request binds target, action, expected epoch or configuration generation, caller authority and operation identity. Retrying a command must not activate an extra instance merely because an earlier response was lost. Secrets and private payloads should not be exposed through routine health endpoints or operator logs.

## Service-level objectives and error budgets

Specify the population of valid offered operations, a measurement interval and success conditions before evaluating a change. If 100,000 valid requests are offered in a hypothetical interval with a 99.9% correct-by-deadline objective, the budget is 100 unsuccessful requests. An interval containing 30 errors, 40 rejections and 50 late successes consumes 120 failures if these categories are disjoint and the objective counts each as unsuccessful. The service misses the objective even if no process crashes. Retries must be attributed to the original business request when the objective concerns logical operations rather than individual attempts.

A rollout controller should consider both correctness gates and observed service outcomes. A broken ownership invariant, unauthorized effect or duplicate durable commit is not a tolerable trade for improved latency. For statistical service objectives, compare equivalent traffic classes and workloads; report uncertainty when canary volume is too small to evaluate the chosen threshold. Absence of telemetry is not success.

## Worked incident: a saturated dependency

Suppose a shared storage dependency slows down. Actor queue age increases, in-flight requests accumulate and upstream callers begin retrying. Adding CPU workers may worsen the bottleneck. An operational runbook should first identify the constrained resource and examine deadline attainment, backlog and authoritative settlement. Admission limits and retry budgets contain the growth. Requests that might already have committed enter reconciliation rather than blind replay. Where a dependency is unavailable, a documented degraded read path may remain usable without falsely presenting stale data as current.

A safe recovery sequence reduces offered pressure, preserves required control and reconciliation capacity, verifies dependency recovery, and gradually reopens admission. Use predeclared guard conditions and bounded actions. If the host itself has failed, replacement authority must be established before routing writes. Retain enough failure evidence to investigate the incident without unnecessarily retaining customer payloads. See [Paper 21](21-fault-tolerance.html), [Paper 41](41-backpressure.html) and [Paper 39](39-actor-observability.html).

## Release evidence and change control

A release manifest should bind source and dependency identities, compiler and target profile, artifact digest, approved configuration and executed test receipts. A test report describes the evaluated revision; it does not identify the binary currently serving requests unless the deployment path verifies that binding. Separate candidate construction, validation, approval, activation and live observation. An interrupted deployment may leave a partially updated cohort, so inspect actual generations rather than infer state from the intended configuration.

Propose a small control-plane model with two desired-state generations and two activation epochs. Check that obsolete commands cannot overwrite newer intent, unauthorized actions cannot change placement and a failed readiness gate cannot grant service authority. Mutate the generation check and substitute a different artifact after validation as negative controls.

Compare representative actor-based and conventional service deployments using the same workload and fault assumptions. Record service objectives, resource consumption, deployment and recovery duration, operator interventions and evidence gaps. The [compiler/runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) motivates a common observable contract, not a claim that these operational facilities are already available. Qualification requires actual deployed artifact and guest-level evidence.

## Evidence status

Compare recovery, deployment toil, resource cost and service-level objectives with a conventional stack. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 04](04-actor-runtime-and-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

