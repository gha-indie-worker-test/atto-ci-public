---
layout: whitepaper
title: "Safety-Critical Software Development with AttoLang"
permalink: /whitepapers/36-safety-critical.html
description: "Safety-critical engineering needs traceable requirements, restricted semantics and evidence, not a language marketing label."
---

# Safety-Critical Software Development with AttoLang

**Technical Papers · Paper 36 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Safety-critical engineering needs traceable requirements, restricted semantics and evidence, not a language marketing label.

## The AttoLang direction

Use explicit resource limits, typed errors and independently checked invariants within a documented subset. Maintain tool qualification, hazard analysis and change control appropriate to the domain.

<figure class="wp-figure">
  <img src="/whitepapers/assets/36-safety-critical.svg" alt="Assurance from hazards to target evidence: Hazards and requirements; Verified design and implementation; Target assurance case. Bound claims to assumptions; Independent evidence and review." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/36-safety-critical.svg" aria-label="Open full-size SVG diagram for paper 36">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Consider a controller that receives sensor readings, checks their validity and decides whether to command an actuator. Its safety requirements must name unacceptable outcomes, environmental assumptions and response deadlines. Ownership and checked arithmetic may reduce certain implementation hazards, but the complete controller still requires timing, hardware, integration and safety-case evidence.

## Which standards apply and what they require

- **Avionics.** DO-178C sets software objectives by design assurance level (A to E). Its supplements cover tool qualification (DO-330), model-based development (DO-331), object-oriented technology (DO-332) and formal methods (DO-333). A compiler whose output is not otherwise verified must be qualified as a tool.
- **Automotive.** ISO 26262 grades risk from ASIL A to ASIL D and requires tool confidence levels for compilers.
- **Industrial, rail and medical.** IEC 61508 (SIL 1–4), EN 50128 for railway software (now EN 50716) and IEC 62304 for medical device software define the equivalent processes.
- **Coding standards.** MISRA C:2023 restricts C to a subset with predictable behaviour; teams enforce it with static analysers.
- **Qualified toolchains exist for Rust.** Ferrocene was qualified in 2023 for ISO 26262 ASIL D and IEC 61508 SIL 4, and later for IEC 62304. SPARK/Ada and AbsInt's aiT (worst-case execution time analysis) are long-standing certified tools.

Atto is not qualified under any of these standards. The paper describes what qualification would require; it does not claim that it has been done.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Hazard analysis | Identify hazardous states, credible fault scenarios and required mitigations. | A type-safe implementation may still make an unsafe control decision. | Trace each identified hazard to a verifiable requirement. |
| Requirements | Define invariants, timing limits and safe fallback behavior. | A vague requirement may admit incompatible interpretations. | Use boundary and fault examples to validate requirement meaning. |
| Ownership | Identify the guarantees actually provided by the selected language subset and target. | Unsafe foreign code can violate assumptions outside the checker. | Run negative ownership cases and review unsafe boundaries. |
| Arithmetic | Specify checked overflow, ranges, rounding and sensor validation. | A valid integer type may still represent a physically invalid reading. | Test range, conversion and arithmetic boundaries. |
| Scheduling | Define task priorities, resource bounds and timing assumptions for the target. | Good sampled p99 latency is not a worst-case timing guarantee. | Measure representative paths and obtain separate timing analysis where required. |
| Failure behavior | Specify behavior for missing, stale or invalid inputs and dependency failures. | Automatic restart may be unsafe for an actuator with unknown state. | Inject sensor faults and verify defined safe responses. |
| Redundancy | Analyze independence, common-cause failures and decision logic. | Redundant software may share the same design error. | Exercise correlated and independent faults separately. |
| Compiler assurance | Use appropriate validation, qualified processes or other required assurance evidence. | A verified source model may diverge from compiled machine behavior. | Execute boundary and fault fixtures on the actual target. |
| Configuration | Pin and review changes with traceable evidence. | A configuration change can invalidate earlier timing or safety conclusions. | Reproduce builds and compare configuration manifests. |
| Verification independence | Record who checked requirements, models and execution evidence under applicable process. | Self-confirming tests may reuse an erroneous oracle. | Use independent reference cases and review counterexamples. |
| Standards boundary | Determine required processes, certification and qualified tools with responsible experts. | A language feature or benchmark is not a certificate of compliance. | Map actual assurance artifacts to applicable requirements. |
| Evidence | Preserve exact revisions, assumptions, fault coverage and unresolved gaps. | A successful demonstration cannot certify an entire safety-critical product. | Require target-specific review, testing and applicable independent assessment. |

## Build an assurance argument around a restricted profile

Safety is a system property, not a property of a language name. Define the operating environment, hazardous outcomes, admissible faults, required mitigation, timing boundary and responsible external components before selecting a language subset. A source-language guarantee matters only if compiler, runtime, hardware and foreign interfaces preserve it under the stated assumptions.

A proposed restricted profile could require checked numeric operations where relevant, explicit failure outcomes, bounded queues, bounded resource use, documented suspension points and constrained foreign calls. Whether recursion, dynamic allocation, hot replacement or a particular scheduler is admissible depends on the system's hazard analysis and evidence. A deployment that prohibits code upgrades during operation is a valid profile; a hot-upgrade feature does not automatically belong in a safety-critical configuration.

| Candidate requirement | Evidence needed | Residual assumption |
|---|---|---|
| No stale mutable access | Ownership negative fixtures and scoped proof | Foreign adapter honors lifetime contract |
| Invalid reading cannot authorize a command | Reviewed domain invariant and boundary tests | Sensor representation and calibration valid |
| Controller enters designated response by deadline | Timing analysis and target fault tests | Scheduling and hardware assumptions hold |
| Queue exhaustion has a defined outcome | Admission state model and guest tests | External producer follows specified protocol |
| Replacement cannot bypass configuration controls | Signed identity, change review and integration checks | Trust roots and deployment enforcement effective |

These are examples of traceability, not a complete assurance case. No standard-specific compliance claim is made. The applicable domain, edition, assurance level and authority must be established independently before deciding what certification or tool qualification is required.

## Worked example: an abstract guarded output controller

Model a hypothetical controller with states Uninitialized, Monitoring, Faulted and Inhibited. Its inputs are a reading, a validity indication, a freshness witness, a permitted range and a logical clock. A transition may issue an abstract command only in Monitoring with a valid fresh reading and satisfied independent authorization conditions. Other transitions enter a domain-defined response state. This is a research example, not an implementation for a real actuator.

Let Allowed(s, input) be the reviewed command predicate. The safety invariant is that every emitted command has a corresponding state and input satisfying Allowed at its authorization point. Prove that initialization emits no command, every command-producing transition checks the predicate, and all other transitions preserve the invariant. That proof says nothing about whether Allowed itself matches the physical hazard analysis. An omitted environmental condition can make a perfectly proved controller unsafe.

A freshness check also needs careful arithmetic and clock semantics. A reading can be valid but stale, a clock can reset, and a delayed output can arrive after the conditions that authorized it have changed. Specify whether command authorization includes a validity window, generation or fencing witness, and what the external endpoint does with a stale command. A timeout is not proof that a previously authorized action did not occur.

## Timing and failure containment

For a restricted periodic task model, establish bounds for execution, blocking, interrupt interference, communication and response delivery; verify the resulting scheduling analysis on the actual configuration. Actor queue admission and cancellation must be within the defined boundary. A p99.9 measurement does not certify a worst-case deadline. Dynamic memory management may require a bounded allocator and reclamation profile; logical deterministic destruction alone is insufficient to establish a numerical time bound.

A supervisor restart is not necessarily a safe response. Restarting an actor can lose volatile state while an external effect persists. Require the system-specific recovery protocol to reconcile external state, inhibit unsafe output while the state is uncertain and reestablish authority before normal operation. Shared failure causes, including a defective requirement or compiler, can invalidate apparently redundant implementations.

## Evidence and controlled change

Use immutable requirement IDs and a matrix linking hazard, requirement, model obligation, source, target fixture, result and residual assumption. Separate static proof, bounded model exploration, host tests, guest execution and system integration evidence. A candidate evidence record should contain the exact source and dependency tree, compiler/runtime and hardware profile, analysis tool version, test configuration, reviewer and observed outcome. Unknown, unsupported and not-executed results remain distinct from pass.

Proposed negative controls remove the freshness check, permit output from the wrong state, overflow a numeric conversion, drop a required fault notification and replace a compiler assumption without invalidating evidence. The corresponding independent checks should detect these mutations. Add target fault injection and integration review; no finite test suite establishes arbitrary fault freedom.

A change to compiler flags, runtime scheduler, foreign library or deployment configuration can invalidate assurance even without source changes. The [compiler/runtime editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) describes a portability direction; actual safety evidence must qualify the selected profile separately. See [Paper 28](28-tail-latency.html), [Paper 34](34-safe-arithmetic.html) and [Paper 35](35-translation-validation.html). This research proposes an assurance process, not a certification of AttoLang or advice to deploy an unqualified controller.

## Evidence status

Trace requirements to tests and proofs; obtain independent assessment before any certification claim. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 06](06-type-system-and-static-guarantees.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

