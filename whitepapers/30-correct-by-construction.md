---
layout: whitepaper
title: "Correct by Construction: Engineering Methodologies for AttoLang"
permalink: /whitepapers/30-correct-by-construction.html
description: "Make invalid states unrepresentable, establish invariants before implementation, and verify the refinement from specification to executable code."
---

# Correct by Construction: Engineering Methodologies for AttoLang

**Technical Papers · Paper 30 · Version 0.5 · 12 December 2026**  
**Status:** Research methodology and proposed engineering discipline. This is not a claim that AttoLang or its compilers are fully verified.

## Abstract

The cheapest defect is the one the architecture cannot express. Correct by construction means designing a system so that specified properties follow from its representation and permitted operations, rather than relying on downstream testing to discover violations. It does not mean that a program automatically satisfies every user requirement.

<figure class="wp-figure">
  <img src="/whitepapers/assets/30-correct-by-construction.svg" alt="Contracts from specification to executed evidence: Domain invariants; Typed and verified transformations; Guest and deployment evidence. Prevent invalid states; Validate assumptions and limitations." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Correctness is a chain of obligations, not a single test or solver result. <a href="/whitepapers/assets/30-correct-by-construction.svg" aria-label="Open full-size SVG diagram for paper 30">Open full-size diagram (SVG)</a></figcaption>
</figure>

## 1. Construct systems around invariants

Start with the properties that must survive every operation: memory ownership, isolation, resource conservation, error propagation, and valid lifecycle transitions. Use algebraic data types, opaque constructors, checked conversions, ownership and explicit effects to exclude invalid states where possible. Where static exclusion is insufficient, enforce checked transitions and fail closed.

| Methodology | AttoLang application |
|---|---|
| Type-driven design | Represent success, failure and absence explicitly; prohibit unsupported operations at compile time. |
| Design by contract | Specify preconditions, postconditions, invariants and failure atomicity before implementation. |
| Refinement and proof | Show that a concrete representation or lowering preserves the abstract contract. |
| State-machine construction | Restrict actor, task and resource transitions; distinguish logical completion from physical retirement. |
| Translation validation | Check that each admitted compiler transformation preserves observable semantics. |
| Property and differential testing | Challenge the implementation and its assumptions using generated cases, independent oracles and negative controls. |

Types can constrain construction, but a wrongly specified type can still encode the wrong business rule. Tests and independent review remain essential.

## 2. An example: cancellation is not reclamation

Model a resource-owning invocation with four states: Idle, Pending, Retiring and Retired. Admission creates a unique invocation identity and charges capacity. Cancellation or completion changes Pending to Retiring without refunding physical capacity. A matching physical acknowledgement retires it and releases the charge exactly once. Stale or duplicate acknowledgements change nothing.

The invariant is that charged capacity equals the outstanding physical obligations. Show that it holds initially and is preserved by every admitted transition, including rejection. A deliberately weakened model that refunds on cancellation should produce a counterexample. Then separately establish that the actual runtime's synchronization, identities and storage operations refine the model.

This is a methodology example, not a claim that every backend currently implements the protocol.

## 3. Proof-driven development, not proof-shaped documentation

1. Specify observable behavior, environmental assumptions and failure semantics.
2. Define valid states, transitions and invariants independently of implementation.
3. Establish initialization and inductive preservation; model liveness and fairness separately.
4. Construct the implementation from the admitted operations and isolate unavoidable unsafe or platform-specific code.
5. Validate refinement, machine arithmetic, memory ordering and compiler transformations where applicable.
6. Execute positive, negative, differential and real guest tests; retain exact-revision evidence and make unsupported behavior explicit.

SMT solvers can discharge arithmetic and bounded transition obligations; model checking can explore finite interleavings; interactive theorem proving can express stronger inductive properties. None automatically proves that a production implementation matches its model. SAT counterexamples expose possible violations; UNSAT excludes counterexamples only within the encoded assumptions. Unknown and timeout are not passes.

## 4. Correctness across the compiler pipeline

A checked source program is not enough if a lowering loses ownership, evaluation order or overflow semantics. AttoLang should carry explicit semantic contracts through typed source, SSA or other intermediate representations, optimization, backend lowering and executable guests. Compare independent backends against a canonical contract, reject unsupported constructs before emission, and use translation validation for selected transformations.

AttoIndex can help locate dependencies, call sites, effects and affected invariants. Its facts are not a proof system: incomplete coverage, uncertain edges and structural paths must remain explicit.

## 5. Evidence and release gates

For each claimed property publish the specification revision, model and assumptions, solver inputs and results, negative controls, exact compiler and runtime revisions, and relevant executed guest tests. Record the trusted computing base and unproved obligations. A zero-step workflow is not execution. A bounded proof is not an unbounded theorem; a host proof is not guest conformance; successful tests do not certify the absence of all defects.

The objective is not to stop testing. It is to make incorrect behavior harder to construct, easier to detect, and more expensive to introduce accidentally.

## References and research directions

- [AttoLang specification](https://github.com/atto-lang/atto-spec) — source and runtime contracts.
- [AttoIndex](https://github.com/atto-lang/atto-index.rs) — compiler-native semantic facts and explicit uncertainty.
- [Dijkstra, A Discipline of Programming](https://www.cs.utexas.edu/~EWD/) — reasoning from program properties.
- [Lamport, TLA+](https://lamport.azurewebsites.net/tla/tla.html) — specification of concurrent and distributed systems.
- [Z3](https://github.com/Z3Prover/z3) — satisfiability modulo theories.
- [Paper 31: Ownership verification](31-ownership-verification.html), [Paper 32: Verified scheduling](32-verified-scheduling.html), [Paper 35: Translation validation](35-translation-validation.html).

**Evidence boundary:** This paper defines a methodology and an illustrative invariant; it reports no new solver execution or production proof. See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

## Design extension and worked example

An inventory service is designed so an accepted reservation cannot make available stock negative. A typed command, ownership boundary and checked arithmetic can restrict invalid transitions. A state-machine model explores reserve, release and retry interactions. Guest-level and persistence tests then check whether the implementation matches those assumptions; no single layer proves the complete system.

## How correct-by-construction methods are used in industry

- **The B method** was used to build the safety-critical software of the driverless Paris Métro Line 14 (Météor, 1998). The specification was refined into proven code, and the line is widely cited as having had no faults found in the proven code after it entered service.
- **SPARK** (a provable subset of Ada) is used in avionics, rail and security products. Its tools prove the absence of run-time errors (overflow, out-of-bounds access, division by zero) and can prove functional properties.
- **TLA+ at Amazon.** Newcombe et al., *How Amazon Web Services Uses Formal Methods* (CACM 2015), report that model checking found subtle design bugs in DynamoDB, S3 and other services, which testing had missed.
- **Verified programming languages.** Dafny (used at AWS, including for the Cedar authorization language), F* (used for HACL*, the verified cryptography now in Firefox and the Linux kernel) and Verus (verified Rust) prove code against specifications as it is written.

These projects share one pattern: they choose a small, critical part, write a precise specification, and keep the proof checked as the code changes.

## Current Atto evidence

- CBC21 (verified hot upgrade) is specified in atto-spec #680 with an SMT model. The conformance registry HU01–HU16 is in atto-platform-conformance #1863. The compile-time state-upgrade check is merged on LLVM, Java, Rust, .NET and Cranelift. LLVM, Java and Rust give the same verdicts on a shared set of test changes (conformance #2418 and #2543; LLVM cannot express 3 of the 14 changes, so those are excluded for it). .NET and Cranelift have each been checked only against their own runtime. Cranelift's check is a library call with no CLI command yet. Equal outcomes from one pinned source on every backend (HU16) are not recorded yet.
- The migration budget (HU14) is tested end to end at the LLVM deploy layer (llvm #2495, conformance #2366) and recorded as runtime-enforced on .NET (conformance #2411).
- The CBC14 proof-cache controls were ported from Python to Rust (conformance #1895).
- A syntax for explicit migrations (`upgrade from` / `downgrade to`) is merged in atto-spec #1105 as a proposal only. It has not been accepted as language syntax.
- None of this is a proof of the whole compiler. Each item is labelled TESTED, RUNTIME_ENFORCED, UNSUPPORTED or NOT_EXECUTED in the evidence files.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Invariants | Define initial conditions, allowed transitions and prohibited states. | A broad statement that code is safe may be impossible to falsify. | Give positive and negative examples for each invariant. |
| Types | Choose types that express the domain contract without hiding runtime preconditions. | A valid type may still contain a business-invalid value. | Test construction and boundary validation. |
| Ownership | Specify transfer, borrow and destruction rules and their exceptions. | A source-level discipline may be weakened by an unsafe foreign boundary. | Use compile-fail fixtures and targeted FFI tests. |
| Effects | Describe effects where the language contract permits and separate pure computation. | A seemingly pure transformation may perform hidden I/O. | Compare effects and observable outputs. |
| Protocols | Specify message outcomes, ordering scope, admission and terminal conditions. | Type-correct messages can still arrive in an invalid protocol state. | Model accepted and rejected transitions. |
| Arithmetic | Choose checked operations or another explicit arithmetic contract. | Host-language overflow can produce backend divergence. | Run exact boundary arithmetic fixtures. |
| Model checking | State bounds, fairness assumptions and abstractions explicitly. | A bounded result may be mistaken for an unbounded proof. | Publish model configuration and counterexample traces. |
| Proof obligations | Connect verified rules to actual implementation structures. | An omitted cancellation or native effect may invalidate the argument. | Review assumptions against real execution paths. |
| Compiler validation | Check observable outcomes or translation obligations at each selected boundary. | A verified source type checker does not prove optimizer correctness. | Compare optimized and reference guest execution. |
| Testing | Include failure paths, concurrency races and resource limits. | A happy-path suite may never exercise the safety property. | Use mutation tests or deliberate violations to show oracle sensitivity. |
| Operational assurance | Record target capabilities, configuration and recovery procedures. | A correct model may assume durability that is disabled in deployment. | Inject failures under representative deployed configuration. |
| Evidence governance | Publish exact revisions, assumptions, coverage and unresolved limitations. | Combining unrelated receipts can create a false parity claim. | Require an independently checkable evidence ledger. |

## An inductive argument with an explicit abstraction boundary

Consider a language-neutral resource registry with a fixed capacity K and a finite collection of invocation records. A record is either pending, retiring or physically settled. Each accepted invocation has a unique identity and a positive charge. Let C be the sum of charges for pending and retiring invocations. The intended invariant is 0 ≤ C ≤ K, with every outstanding physical obligation represented exactly once.

Initially there are no records and C = 0. Admission of charge x is legal only if x is positive, the identity is fresh and x ≤ K − C. Admission increases C by x and adds a pending record. Logical cancellation changes pending to retiring without changing C. Physical settlement of a matching outstanding record removes its charge exactly once. Rejection, stale settlement and duplicate settlement do not change C.

Under the abstract assumptions that each transition is atomic, identity is not reused while stale settlements remain possible, and charges correspond to actual physical obligations, the invariant follows by induction: admission respects the upper bound, cancellation preserves the sum, settlement subtracts an existing charge, and the other transitions leave the state unchanged. This is a mathematical proof sketch of a small abstract model, not a proof of a runtime implementation. It does not establish eventual settlement or the validity of its assumptions.

| Obligation | Candidate verification method |
|---|---|
| Initialization and preservation | Inductive proof or SMT checks of transition implications |
| Reachable interleavings | Bounded model checking with explicit limits |
| Progress and fairness | Separate temporal properties and environment assumptions |
| Atomic transition refinement | Linearization argument and concurrency validation |
| Machine representation | Checked arithmetic, generation handling and memory-order analysis |
| Real integration | Exact-target guest execution, fault injection and independent oracles |

## Counterexamples and nonvacuity

For K = 1, admit one invocation with charge 1, request cancellation and mistakenly refund its capacity while physical work is still running. Admit a second invocation with charge 1. The ledger can claim one unit charged while two physical obligations remain outstanding. This counterexample is derived from the deliberately weakened abstract transition, not from an executed solver or a discovered production defect.

A proof must also establish that its preconditions describe meaningful reachable situations. A verification condition with contradictory assumptions may be trivially valid. Require a witness for valid admission, exhaustion, rejection, cancellation, late settlement and duplicate settlement. A useful mutation suite removes the capacity guard, permits duplicate refunds, reuses an identity prematurely and treats cancellation as physical settlement. Each defect should violate a specific independent obligation; a mutation that cannot be detected indicates either an equivalent change or an insufficient model/oracle that needs investigation.

## From abstract states to implementation evidence

A refinement mapping connects concrete queue entries, native handles, leases and ledger counters to the abstract invocation records. It must explain intermediate states such as an acquired reservation before publication or a completion awaiting cleanup. A lock or atomic operation is not automatically the linearization point for every observable outcome; identify which transition each operation implements and what synchronization makes it valid.

Proof obligations should bind the semantic version, canonical formula, relevant dependencies, target profile and checker identity. A change to the resource contract or implementation may invalidate proof evidence even when tests remain green. Check proof certificates independently where possible, and distinguish untrusted proof generation from the trusted checking boundary. A solver timeout, missing proof or unsupported backend is not a successful discharge.

For implementation qualification, combine abstract-model checks, independently specified negative fixtures and actual backend-specific tests. Exercise foreign callbacks, actor closure, ownership transfer, cancellation and generation reuse under concurrency. Include compiler lowering and target memory-model assumptions when required. See [Paper 31](31-ownership-verification.html), [Paper 32](32-verified-scheduling.html), [Paper 34](34-safe-arithmetic.html) and [Paper 35](35-translation-validation.html). A credible assurance argument states exactly which obligations remain open, rather than merging host tests, model results and guest receipts into one undifferentiated correctness badge.

## Evidence status

No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

