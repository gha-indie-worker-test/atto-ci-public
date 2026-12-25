---
layout: whitepaper
title: "Safety-Critical Software Development with AttoLang"
permalink: /whitepapers/36-safety-critical.html
description: "Safety-critical engineering needs traceable requirements, restricted semantics and evidence, not a language marketing label."
---

# Safety-Critical Software Development with AttoLang

**Technical Papers · Paper 36 · Version 0.4 · 11 December 2026**  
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

## Hazard analysis

Safety-critical engineering begins with hazards and their consequences, not language selection.

- **Design obligation:** Identify hazardous states, credible fault scenarios and required mitigations.
- **Failure mode:** A type-safe implementation may still make an unsafe control decision.
- **Proposed evaluation:** Trace each identified hazard to a verifiable requirement.


## Requirements

Safety requirements need precise conditions and acceptable responses.

- **Design obligation:** Define invariants, timing limits and safe fallback behavior.
- **Failure mode:** A vague requirement may admit incompatible interpretations.
- **Proposed evaluation:** Use boundary and fault examples to validate requirement meaning.


## Ownership

Static lifetime and alias rules can reduce specific memory hazards.

- **Design obligation:** Identify the guarantees actually provided by the selected language subset and target.
- **Failure mode:** Unsafe foreign code can violate assumptions outside the checker.
- **Proposed evaluation:** Run negative ownership cases and review unsafe boundaries.


## Arithmetic

Control decisions can depend on bounded numeric values and unit conversions.

- **Design obligation:** Specify checked overflow, ranges, rounding and sensor validation.
- **Failure mode:** A valid integer type may still represent a physically invalid reading.
- **Proposed evaluation:** Test range, conversion and arithmetic boundaries.


## Scheduling

A deadline requires analysis of execution, blocking and interference.

- **Design obligation:** Define task priorities, resource bounds and timing assumptions for the target.
- **Failure mode:** Good sampled p99 latency is not a worst-case timing guarantee.
- **Proposed evaluation:** Measure representative paths and obtain separate timing analysis where required.


## Failure behavior

A safety response may require controlled degradation or a defined safe state.

- **Design obligation:** Specify behavior for missing, stale or invalid inputs and dependency failures.
- **Failure mode:** Automatic restart may be unsafe for an actuator with unknown state.
- **Proposed evaluation:** Inject sensor faults and verify defined safe responses.


## Redundancy

Multiple channels can improve fault tolerance under specific assumptions.

- **Design obligation:** Analyze independence, common-cause failures and decision logic.
- **Failure mode:** Redundant software may share the same design error.
- **Proposed evaluation:** Exercise correlated and independent faults separately.


## Compiler assurance

Compiler defects can invalidate properties established at source level.

- **Design obligation:** Use appropriate validation, qualified processes or other required assurance evidence.
- **Failure mode:** A verified source model may diverge from compiled machine behavior.
- **Proposed evaluation:** Execute boundary and fault fixtures on the actual target.


## Configuration

Toolchain, hardware, build flags and runtime settings form part of the assurance baseline.

- **Design obligation:** Pin and review changes with traceable evidence.
- **Failure mode:** A configuration change can invalidate earlier timing or safety conclusions.
- **Proposed evaluation:** Reproduce builds and compare configuration manifests.


## Verification independence

Independent review and diverse verification methods can reveal shared assumptions.

- **Design obligation:** Record who checked requirements, models and execution evidence under applicable process.
- **Failure mode:** Self-confirming tests may reuse an erroneous oracle.
- **Proposed evaluation:** Use independent reference cases and review counterexamples.


## Standards boundary

Applicable safety standards depend on domain and product context.

- **Design obligation:** Determine required processes, certification and qualified tools with responsible experts.
- **Failure mode:** A language feature or benchmark is not a certificate of compliance.
- **Proposed evaluation:** Map actual assurance artifacts to applicable requirements.


## Evidence

A safety case connects scoped claims to evidence and acknowledged residual risk.

- **Design obligation:** Preserve exact revisions, assumptions, fault coverage and unresolved gaps.
- **Failure mode:** A successful demonstration cannot certify an entire safety-critical product.
- **Proposed evaluation:** Require target-specific review, testing and applicable independent assessment.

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

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Trace requirements to tests and proofs; obtain independent assessment before any certification claim.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 06](06-type-system-and-static-guarantees.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
