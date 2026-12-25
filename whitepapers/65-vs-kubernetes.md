---
layout: whitepaper
title: "AttoLang and Kubernetes: Complementary Orchestration"
permalink: /whitepapers/65-vs-kubernetes.html
description: "Kubernetes reconciles containers and pods; Atto's runtime would reconcile actors inside those pods. This paper separates the two layers and shows where each must own capacity, health and rollout."
---

# AttoLang and Kubernetes: Complementary Orchestration

**Technical Papers · Paper 65 · Version 0.5 · 12 December 2026**  
**Status:** Comparison paper. Statements about the other system come from its official documentation as of December 2026; Atto columns describe the design, not implemented or measured behaviour.

## Summary

Kubernetes and an actor runtime solve the same kind of problem at different scales. Both compare desired state with observed state and restart, replace or reschedule what has drifted. Kubernetes does this for containers, using seconds-scale probes and process restarts. An Atto runtime would do it for actors inside a process, in microseconds and without a restart. Atto does not replace Kubernetes: it runs inside pods that Kubernetes schedules. The design question is which layer owns which decision.

<figure class="wp-figure">
  <img src="/whitepapers/assets/65-vs-kubernetes.svg" alt="Complementary orchestration boundaries: Kubernetes workload orchestration; AttoLang in-process actor management; Layered deployment and recovery. Pods, controllers and desired state; Actor supervision and message processing." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/65-vs-kubernetes.svg" aria-label="Open full-size SVG diagram for paper 65">Open full-size diagram (SVG)</a></figcaption>
</figure>

## How Kubernetes works

- **Reconciliation.** Controllers watch the API server and act to move observed state towards the declared spec. Everything — Deployments, ReplicaSets, StatefulSets, the HorizontalPodAutoscaler — is a controller.
- **Rolling updates.** A Deployment replaces pods gradually. The defaults are `maxSurge: 25%` and `maxUnavailable: 25%`. A pod counts as available only after its readiness probe passes.
- **Health.** *Liveness* probes restart a container, *readiness* probes remove it from Service endpoints, and *startup* probes hold off the other two during slow starts.
- **Restart back-off.** A container that keeps crashing restarts with exponentially growing delays, capped at five minutes (`CrashLoopBackOff`).
- **Shutdown.** On termination the kubelet sends `SIGTERM`, waits `terminationGracePeriodSeconds` (30 by default), then sends `SIGKILL`. Draining is the application's job.
- **Resources.** *Requests* drive scheduling. *Limits* are enforced by cgroups: CPU over the limit is throttled, and memory over the limit gets the container OOM-killed. Since Kubernetes 1.35, CPU and memory can be resized in place without recreating the pod.
- **Stateful workloads.** StatefulSets give pods stable names and volumes. A PodDisruptionBudget limits voluntary evictions.
- **Sidecars.** Since 1.33, init containers with `restartPolicy: Always` run as proper sidecars that start before and stop after the main container.

## What each layer should own

| Concern | Kubernetes | Atto runtime |
|---|---|---|
| Unit | Pod / container | Actor |
| Failure detection | Probes, seconds | Supervisor notification on actor failure, immediately |
| Restart | Container restart with back-off | Actor restart; process keeps running |
| Rollout | New pods ([Paper 43](43-rolling-upgrades.html)) | New actor version in running pods ([Paper 69](69-rapid-actor-deployment.html)) |
| Capacity | CPU/memory requests and limits per container | Mailbox and heap budgets per actor, inside the container's limits |
| State identity | StatefulSet ordinal and volume | Logical actor identity and generation |
| Placement | Scheduler chooses nodes | Runtime places actors on processes and cores |

The two layers need to agree in three places:

- **Readiness must reflect actors.** A pod should report ready only when the actors it hosts are ready, or Kubernetes will route traffic to a pod whose actors are still starting.
- **Shutdown must drain actors.** On `SIGTERM` the runtime should stop admitting messages and hand off or persist actor state within the grace period.
- **Budgets must nest.** Actor heap and mailbox budgets have to sum to less than the container memory limit, or the kernel's OOM killer, not the runtime, decides what dies.

## Where Kubernetes is ahead

Kubernetes is the de facto standard for running containers. It has a large ecosystem (service meshes, operators, autoscalers) and handles concerns Atto never will, such as node failure, networking, volumes and multi-tenant scheduling. Atto should integrate with it, not compete.

## A fair test

Deploy the same service two ways: one actor per pod, and many actors per pod with Atto supervision.

1. Crash one actor repeatedly. Compare time to recovery and the effect on other actors (pod restart against actor restart).
2. Roll out a new version. Compare time to complete, dropped requests, and connections reset.
3. Exceed memory. Record whether the runtime rejects work or the container is OOM-killed.
4. Send `SIGTERM` under load and count lost in-flight messages.

Record Kubernetes version, resource settings, Atto backend and commit. No results exist yet.

## References

- [Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), [Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/), [Probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
- [Resource management for pods and containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/), [In-place pod resize GA (1.35)](https://kubernetes.io/blog/2025/12/19/kubernetes-v1-35-in-place-pod-resize-ga/)
- [Sidecar containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)
- Related: [Paper 37](37-platform-engineering.html), [Paper 38](38-actor-orchestration.html), [editorial evidence policy](README.html), [publication status](STATUS.html)
