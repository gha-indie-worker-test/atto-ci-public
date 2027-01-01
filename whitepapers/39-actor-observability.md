---
layout: whitepaper
title: "In-Process Observability and Actor-Level Telemetry"
permalink: /whitepapers/39-actor-observability.html
description: "A process metric cannot explain which actor is consuming memory, queue capacity or CPU."
---

# In-Process Observability and Actor-Level Telemetry

**Technical Papers · Paper 39 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

A process metric cannot explain which actor is consuming memory, queue capacity or CPU.

## The AttoLang direction

Expose bounded per-actor and aggregate metrics, logical trace identity and lifecycle events; limit cardinality, avoid payload logging and account for telemetry overhead.

<figure class="wp-figure">
  <img src="/whitepapers/assets/39-actor-observability.svg" alt="Actor telemetry across message boundaries: Message / trace context; Actor runtime events; Metrics logs and traces. Bound cardinality and cost; Correlate without exposing payloads." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/39-actor-observability.svg" aria-label="Open full-size SVG diagram for paper 39">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An order request crosses an order actor, inventory actor and a remote fulfillment adapter. A trace should show admission, queue residence, execution and downstream wait for the same operation. Metrics aggregate outcomes by stable dimensions, while trace events retain finer identities under a sampling and retention policy. Payload fields are not automatically safe to log.

## How production runtimes expose telemetry

- **OpenTelemetry SDKs** export spans through a batch span processor that buffers up to 2,048 spans by default and drops spans when the buffer is full rather than blocking the application. Dropped-span counts should be exported as a metric.
- **W3C Trace Context** defines the `traceparent` header (trace ID, parent span ID, flags), which carries a trace across process and vendor boundaries.
- **Cardinality.** Prometheus stores one time series per unique label combination. Labelling metrics with user IDs or actor IDs creates millions of series and is the most common cause of monitoring outages. Per-entity detail belongs in traces or logs.
- **Per-process introspection.** The BEAM's `erlang:process_info/2` returns a process's message-queue length, reductions and memory. Java Flight Recorder records events continuously with about 1% overhead in its default configuration. Go exposes `runtime/metrics`.
- **eBPF profilers** (Parca, Pyroscope, Datadog and the OpenTelemetry eBPF profiler) sample stacks of every process from the kernel without instrumenting the application.

Atto's per-actor telemetry follows these limits: bounded buffers that drop and count, low-cardinality metric labels, and actor identity in traces rather than metric labels.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Identity vocabulary | Attach stable deployment and operation context to lifecycle events. | A recycled instance ID can conflate unrelated histories. | Restart actors and verify traces distinguish generations. |
| Correlation | Propagate correlation and causation IDs across accepted boundaries. | A new trace per hop can hide the origin of a failure. | Trace a request through local and remote messaging. |
| Queue timing | Record admission and dispatch using monotonic clocks where possible. | A slow request may be attributed to compute when it waited in a queue. | Induce backlog and compare timing components. |
| Outcome metrics | Count offered work and terminal outcomes without double counting retries. | Recording only completed requests hides overload. | Saturate admission and reconcile request counters. |
| Cardinality | Aggregate on controlled labels; retain high-cardinality detail in sampled traces. | Telemetry memory may grow with tenant or actor count. | Generate high-cardinality traffic and inspect resource limits. |
| Privacy | Use allowlisted structured attributes, redaction and retention controls. | Default payload logging may disclose sensitive state. | Run synthetic sensitive values through telemetry paths and check absence. |
| Sampling | Specify baseline, error and tail-sampling policy with bounded buffers. | An unsampled incident may lack sufficient diagnostic context. | Inject rare failures and measure capture rate. |
| Backpressure | Bound queues and expose dropped or delayed telemetry without blocking critical work. | A failed exporter can stall the actor service. | Disable export destination and verify service continues under policy. |
| Supervision events | Record cause classification, generation and recovery outcome. | A restart counter alone cannot show repeated failed recovery. | Induce persistent failure and inspect event sequence. |
| Deployment events | Correlate artifact identity and rollout cohort with request outcomes. | Comparing mixed-version traffic without labels obscures regressions. | Run a canary with an induced latency regression. |
| Clock boundaries | Use local durations and document clock uncertainty for cross-host ordering. | Negative apparent duration may result from clock skew. | Offset test clocks and inspect trace interpretation. |
| Evidence | Record overhead, export loss, privacy checks and guest execution. | A host-only telemetry demo does not prove every actor path is instrumented. | Compare enabled and disabled instrumentation with the same workload. |

## A causal event model rather than unrestricted logging

A proposed runtime event vocabulary distinguishes logical actor identity, activation epoch, operation ID, message attempt ID, execution context and artifact generation. A single business operation can generate several attempts and multiple messages. An operation ID groups related work; a causation edge identifies the message or transition that produced the next event. An activation epoch prevents an instance ID reused after restart from conflating distinct lifecycles.

Instrument admission, dispatch, suspension, resumption, completion, cancellation and durable settlement as distinct events where the runtime has reliable knowledge of them. A trace should not infer a durable commit from a handler returning unless that is exactly the defined contract. Counters, traces and audit records have different completeness and retention requirements. Sampled operational traces cannot be the sole evidence for a durable command ledger.

| Event | Candidate observation | Limitation |
|---|---|---|
| Offered | Logical operation or attempt identity | Caller-side observation may be unavailable |
| Admitted | Queue/domain charge and timestamp | Not completion |
| Dispatched | Activation and local queue residence | Not continuous CPU use |
| Suspended/resumed | Reason category and local elapsed time | Wait may overlap other tasks |
| Settled | Named terminal outcome and authority | External uncertainty needs explicit representation |
| Dropped telemetry | Count and reason | Missing traces cannot be reconstructed from the count |

Local queue duration can be computed using a monotonic clock. Do not subtract arbitrary monotonic timestamps from separate hosts. Cross-host trace ordering should use causal edges and disclose clock synchronization uncertainty; wall time is useful for approximate correlation but may jump. An end-to-end duration can be observed at the caller without requiring global clock equality.

## Worked cardinality and buffering example

Suppose 10,000 logical actors each expose 20 metric series labeled by actor identity. This produces 200,000 series before additional dimensions such as status or protocol. A histogram with ten bucket counters, a count and a sum can multiply storage further, depending on the representation. Aggregating those same 20 series across 50 bounded actor classes would produce 1,000 class-level series under the simplified assumptions. The per-actor detail is still useful in traces, bounded diagnostic snapshots or authorized targeted inspection. It need not be a permanent metric label.

If an exporter accepts 50,000 events per second averaging 200 bytes of raw payload, the offered stream is about 10 MB/s before framing and metadata. A hypothetical 20 MB buffer fills in two seconds if the exporter stops and no events are discarded or compressed. This arithmetic illustrates why exporter failure needs an explicit bounded policy. Do not block business progress indefinitely on a best-effort telemetry channel. Report loss using bounded counters, and keep any required security or durability audit on a separately specified reliable path.

## Accurate outcome accounting and privacy

For a closed observation cohort, reconcile the number of logical offered operations with terminal outcomes and still-pending operations. A retry increases attempt count but should not automatically create a new logical operation. An operation that times out at its caller may commit later; represent caller outcome and eventual effect settlement separately. Report incomplete observations when telemetry is sampled or dropped, rather than claiming exact conservation from partial events.

Treat message and error payloads as potentially sensitive. Use an allowlist of safe diagnostic attributes and restrict access to tenant-specific traces. Hashing an identifier does not automatically anonymize it, particularly when the possible inputs are enumerable. Sampling and retention policies must account for private content, trace context from untrusted peers and the risk of unbounded label creation. An external correlation header should not confer authority or override internal identity policy.

## Qualification experiment

Compare instrumentation disabled, aggregate counters only and bounded tracing under the same guest workload. Measure overhead, memory, queue pressure, latency and actual export loss. Inject a stalled exporter, duplicate events, actor restart, clock skew, overload and synthetic secret values. Test rare-error sampling and verify that changing actor count cannot exceed the configured metric-series budget. Deliberately label metrics by arbitrary operation IDs, omit a loss counter or reuse an activation identity as negative controls.

An independent fixture should observe the actual operation outcomes and compare them with emitted records, including missing observations. The event model must not invent a causal relation between unrelated requests. Record target support and compiler/runtime instrumentation coverage; host counters cannot establish complete guest-path coverage. See [Paper 28](28-tail-latency.html) and [Paper 42](42-resource-accounting.html) for complementary measurement contracts.

## Evidence status

Verify accounting accuracy, dropped metrics, cardinality limits and observer overhead under load. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 07](07-execution-context-and-scheduling.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

