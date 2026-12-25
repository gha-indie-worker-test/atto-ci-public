---
layout: whitepaper
title: "A Programming Language for AI-Assisted Software Engineering"
permalink: /whitepapers/44-ai-assisted-engineering.html
description: "AI-generated code needs reliable verification more than persuasive explanations."
---

# A Programming Language for AI-Assisted Software Engineering

**Technical Papers · Paper 44 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

AI-generated code needs reliable verification more than persuasive explanations.

## The AttoLang direction

Explicit effects, ownership, stable diagnostics and compiler facts can make candidate changes easier to inspect mechanically. Agents should receive evidence and uncertainty, not broad permission to rewrite code.

<figure class="wp-figure">
  <img src="/whitepapers/assets/44-ai-assisted-engineering.svg" alt="Evidence-driven AI-assisted development: Specification and constraints; AI proposal and compiler feedback; Review and executed evidence. Static checks reduce some errors; Human intent and evidence remain essential." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/44-ai-assisted-engineering.svg" aria-label="Open full-size SVG diagram for paper 44">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An assistant proposes a change to an actor's reservation handler. The compiler checks types and ownership, but the generated code may still reserve the wrong quantity or mishandle a duplicate. The intended invariant, negative cases and an independent test oracle must be supplied separately. An assistant's confident explanation is not a verification receipt.

## Intent specification

Generated code needs a clear problem statement and acceptance criteria.

- **Design obligation:** Express domain invariants, allowed effects and failure outcomes before synthesis.
- **Failure mode:** A syntactically correct solution can satisfy the wrong requirement.
- **Proposed evaluation:** Use examples distinguishing the intended and plausible wrong behavior.


## Semantic feedback

Structured diagnostics expose compiler facts to tools and developers.

- **Design obligation:** Include location, relevant type or ownership state and stable diagnostic category.
- **Failure mode:** A vague error can lead an assistant to remove a necessary check.
- **Proposed evaluation:** Test diagnostics on intentionally invalid programs.


## Type-directed generation

Types can constrain admissible expressions and message payloads.

- **Design obligation:** Prefer generated candidates that satisfy explicit interfaces and effects.
- **Failure mode:** A valid type may not enforce a business invariant.
- **Proposed evaluation:** Require domain tests in addition to type checking.


## Ownership guidance

Move and borrow rules can constrain generated memory operations.

- **Design obligation:** Preserve ownership contracts instead of suppressing diagnostics.
- **Failure mode:** An assistant may introduce copying or unsafe conversion to silence errors.
- **Proposed evaluation:** Test invalid aliases and resource usage.


## Protocol design

Actor interactions involve legal message sequences and outcomes.

- **Design obligation:** Specify protocol states, admission and reconciliation requirements.
- **Failure mode:** Type-correct commands may still arrive in the wrong state.
- **Proposed evaluation:** Generate protocol traces with negative transitions.


## Code indexing

A semantic index can provide definitions, references and dependency relationships.

- **Design obligation:** Pin indexed source revision and distinguish resolved facts from suggestions.
- **Failure mode:** Stale index data may describe a different API.
- **Proposed evaluation:** Modify a declaration and verify index freshness.


## Tool permissions

AI-assisted tooling may interact with files, build systems and repositories.

- **Design obligation:** Limit actions to authorized scope and review sensitive changes.
- **Failure mode:** An untrusted repository instruction may attempt to redirect actions.
- **Proposed evaluation:** Use benign test inputs containing misleading instructions and check boundaries.


## Test generation

An assistant can propose tests but may share assumptions with its implementation.

- **Design obligation:** Use independently specified oracles and mutation-sensitive negative cases.
- **Failure mode:** Tests can merely restate the generated bug.
- **Proposed evaluation:** Introduce deliberate defects and verify tests fail.


## Formal methods

A tool can help formulate invariants or proof obligations.

- **Design obligation:** Run the actual verifier and inspect assumptions and unresolved goals.
- **Failure mode:** A generated proof-shaped explanation may not be valid.
- **Proposed evaluation:** Check proof artifacts with an independent tool.


## Review

Generated changes require semantic review proportional to risk.

- **Design obligation:** Review scope, concurrency, error paths and integration contracts.
- **Failure mode:** A small textual diff may change a critical invariant.
- **Proposed evaluation:** Compare before and after observable behavior and trace effects.


## Reproducibility

Build and test evidence must identify the evaluated source revision.

- **Design obligation:** Capture toolchain, fixture, environment and actual outputs.
- **Failure mode:** A test receipt from an older branch may not cover the current change.
- **Proposed evaluation:** Verify exact-head execution and stale-result rejection.


## Evidence

AI-assisted productivity and correctness are separate measurable outcomes.

- **Design obligation:** Evaluate time, defect rate, review burden and acceptance criteria under comparable tasks.
- **Failure mode:** A faster generated patch may create more downstream rework.
- **Proposed evaluation:** Run controlled comparisons and disclose uncertainty and limitations.

## The research landscape: specification-first development

Software-writing agents change the cost of producing candidate implementations, but they do not remove the need to establish intent, validate behavior, review effects and maintain the resulting software. The stronger objective is evidence-carrying development: a candidate is easy to inspect, difficult to admit with unresolved obligations, and reproducible at a named source revision. Token efficiency is useful only when the resulting changes also satisfy independent acceptance criteria.

The following research leads consolidate the two earlier candidate Paper 12 surveys ([original draft A](https://github.com/atto-lang/atto-lang.github.io/blob/e166cb489211123c44aa11f4cd6ddd1db8aea447/whitepapers/12-emerging-agent-languages.md), [original draft B](https://github.com/atto-lang/atto-lang.github.io/blob/500af045b58e86142e39458707721f22a1c2bd1c/whitepapers/12-agent-native-programming.md)). They are not independently verified claims about current releases or a ranking. The linked projects and research records need version-pinned primary-source qualification before making comparative implementation claims.

| Research direction | Projects to investigate | Question for AttoLang |
|---|---|---|
| Proof-carrying components | [Truss](https://github.com/finiteloop/truss), [Lean](https://lean-lang.org/) | Can a small checker validate a certificate bound to the exact contract and implementation? |
| Specification-to-code synthesis | [Djinnlang](https://arxiv.org/abs/2609.23954), [Dafny](https://dafny.org/), [LLMLL](https://github.com/machunter/llmll) | Can incomplete or ambiguous specifications be detected before synthesis is accepted? |
| Structured program editing | [Zero](https://github.com/vercel-labs/zerolang), [Edict](https://github.com/Sowiedu/Edict), [X07](https://x07lang.org/docs/0.2.12/language/overview/) | Can typed edits preserve binding identity, comments, contracts and dependency facts? |
| Contract and effect checking | [Vera](https://veralang.dev/), [Vow](https://vow-lang.com/), [AILANG](https://ailang.sunholo.com/), [F*](https://fstar-lang.org/) | Can unresolved effects and vacuous contracts be distinguished from discharged obligations? |
| Systems verification | [Verus](https://github.com/verus-lang/verus), [MoonBit](https://www.moonbitlang.com/) | How are ownership, resource safety, compiler lowering and verification integrated in practice? |
| Canonical and compact representations | [Sigil](https://news.ycombinator.com/item?id=47652386), [NanoLang](https://news.ycombinator.com/item?id=46684958), [B-IR](https://news.ycombinator.com/item?id=46583581), [ilo](https://ilo-lang.ai/), [Zena](https://zena-lang.dev/), [Thermite and Aver leads](https://ilo-lang.ai/docs/ecosystem/languages-for-agents/) | Does reducing representational freedom reduce repair cost without sacrificing semantic clarity? |

The original surveys also record industry commentary on formal verification, candidate historical milestones, language counts, rankings and a reported compositional-verification benchmark. Those remain research leads in the preserved source revisions, not validated statistics in this paper. A project directory, social discussion, or model-generated survey is not a substitute for a primary specification and reproducible experiments. The distinction between specification-first and implementation-first programming is a useful research axis, not a universal chronological taxonomy: assembly, conventional high-level languages, ownership/effect systems and contract-oriented tools coexist.

## Eight separate assurance layers

| Layer | Candidate evidence | What it cannot establish alone |
|---|---|---|
| Syntax | Accepted parser and formatter round-trip | Meaning or correctness |
| Types | Sound typing and stable diagnostics | Business invariants |
| Memory and resources | Ownership, lifetime and cleanup checking | Protocol correctness |
| Concurrency | Isolation, scheduling and cancellation checks | All distributed liveness |
| Domain | Refinements and state invariants | Completeness of the requirements |
| Behavior | Proof or executable oracle against a contract | Correctness of the contract itself |
| Composition | Verified interface assumptions and dependency closure | Correctness of arbitrary external systems |
| End to end | Compiler, artifact, runtime and deployment evidence | Universal correctness outside the named scope |

These levels are dimensions, not a score or a strict ladder. A theorem about a mathematical function cannot establish correct compilation, and a valid proof of an overly weak postcondition cannot establish the intended business behavior. Compositional assurance requires proving that each dependency's guarantees satisfy its consumers' assumptions, preserving those facts when dependencies are replaced, and invalidating evidence if a relevant assumption changes.

## Correct-by-construction research program

The [coordinating specification proposal](https://github.com/atto-lang/atto-spec/pull/631) and related [conformance](https://github.com/atto-lang/atto-platform-conformance/pull/1826), [Java](https://github.com/atto-lang/atto-source.java/pull/3550), [Rust](https://github.com/atto-lang/atto-source.rs/pull/1880) and [LLVM](https://github.com/atto-lang/atto-source.llvm/pull/2120) proposals motivate the following research agenda. These are proposed acceptance targets, not evidence of implementation.

| ID | Initiative | Falsifiable acceptance target |
|---|---|---|
| CBC01 | Refinement types | Valid and invalid implication fixtures |
| CBC02 | Contracts | Static discharge or specified runtime failure |
| CBC03 | Effects and capabilities | Unauthorized actions rejected |
| CBC04 | Affine ownership and typestate | Invalid transitions and moved uses rejected |
| CBC05 | Resource budgets | Observable exhaustion and bound enforcement |
| CBC06 | Typed verification conditions | Independently checked certificates; unknown is explicit |
| CBC07 | Contract quality | Vacuity and mutation tests |
| CBC08 | Specification-only synthesis | Reproducible candidate and reviewed contract |
| CBC09 | Proof-carrying packages | Artifact, dependency and certificate identity binding |
| CBC10 | Counterexamples and repair | Stable replayable witnesses |
| CBC11 | Semantic program graph | Stable declaration identities and dependency edges |
| CBC12 | Typed AST edits | Validated minimal semantic changes |
| CBC13 | Canonical AST | Round-trip and canonicalization fixtures |
| CBC14 | Incremental proof invalidation | Relevant changes invalidate dependent evidence |
| CBC15 | Proof-aware semantic merge | Combined obligations preserved or rechecked |
| CBC16 | Actor protocols | Mailbox and lifecycle negative traces |
| CBC17 | Distributed workflows | Fencing, retries, settlement and crash cases |
| CBC18 | Verified standard library | Portable contracts and independent fixtures |
| CBC19 | Cross-backend verification | Guest outcome receipts per target and mode |
| CBC20 | Agent benchmark | Fixed tasks, reproducible baselines and costs |

Start with diagnostics, canonical structure, effects and basic contracts; then build small independently checked verification components and evidence invalidation. Extend to actor protocols and verified standard-library interfaces only as their contracts mature. Proof-carrying packages, semantic merges and multi-backend qualification require all relevant upstream assumptions to be explicit. See [Paper 30](30-correct-by-construction.html), [Paper 45](45-semantic-indexing.html) and [Paper 53](53-atto-index-rs.html) for complementary engineering and tooling directions.

## Worked example: an overflow-safe withdrawal

For signed 64-bit nonnegative balances, let Money(x) mean that x lies between zero and the maximum signed 64-bit integer. For a withdrawal with balance b and amount a, require Money(b), Money(a) and a ≤ b. The result r = b − a should satisfy Money(r) and r + a = b. This contract rules out a negative balance, but does not itself authorize a debit, guarantee durable commit or prevent duplicate external settlement.

For a second withdrawal c, first establish Money(c) and c ≤ b − a. Replacing the two checks with a + c ≤ b can be unsound if the sum wraps. The compiler must validate any transformation under the actual machine arithmetic and failure semantics. A negative control should delete one precondition, or replace the specified subtraction with addition, and demonstrate that the corresponding independent obligation or test detects it. See [Paper 34](34-safe-arithmetic.html) for arithmetic and [Paper 35](35-translation-validation.html) for lowering.

## Semantic edits, evidence invalidation and merging

A semantic edit should bind an expected source revision and resolved declaration identities, not just line offsets. For example, two agents can independently change a function's precondition and a caller's resource transfer. Textual merging may succeed while the combined program violates the new precondition. Resolve by comparing typed effects, ownership, contract assumptions and dependent call sites. Recheck both branches' obligations against the combined semantic state; never treat two green parent builds as a proof of their merge.

A proposed proof-cache key includes the canonical obligation, language semantics version, compiler/checker identity, target profile and relevant dependency digests. Publishing the cache atomically can protect readers from incomplete updates, but does not prove the compiler generates complete obligations. Reject stale generations and verify certificates against the trusted obligation. An artifact receipt should separately record source head/tree, dependency closure, target, actual executed tests and unsupported or unknown outcomes. An unexecuted check is not a pass.

## Benchmark protocol: evaluate accepted changes, not generated tokens

Use blinded, version-pinned tasks with held-out tests, independent specifications and predefined outcomes. Include new implementations, contract repairs, resource safety, semantic merge, concurrency, dependency failure and cross-backend execution. Hold model/tool access, task time budget and comparable semantics constant; report differences when a language requires additional tooling. Count failed attempts, unresolved proofs and human review effort.

| Dimension | Measurement |
|---|---|
| Productivity | Tokens, tool calls and time per accepted task, including failed attempts |
| Functional correctness | Held-out/adversarial oracle pass rate |
| Formal assurance | Independently discharged obligations; timeout/unknown reported separately |
| Security | Unauthorized capability attempts rejected and mutation detection |
| Repair and maintenance | Cost of correction and semantic conflict resolution |
| Portability | Actual guest behavior per claimed target/profile |
| Performance | Equivalent-work latency, throughput, allocation and resource use |
| Reliability | Crash recovery, cancellation, duplicate-effect reconciliation |

A result on a reference host is useful but cannot qualify an AttoLang guest compiler. The project may target multiple compiler/runtime families; measure each supported feature and revision independently, not an aggregate marketing badge. The standard for improvement is a credible, reproducible advantage on named tasks without silently weakening security, correctness or runtime requirements. No such measured advantage is reported here.

The research combines ideas associated with Rust-style ownership, Pony-style actor isolation, Erlang/OTP supervision, contract-oriented tools such as Dafny and F*, proof checking such as Lean, and declarative programming. These are inspirations rather than statements of equivalence or completed support. The original draft figures and source research remain linked through their exact historical revisions above; the existing Paper 44 diagram and route remain canonical.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Evaluate fixed tasks on correctness, regressions, token use and human review effort; avoid claiming agent productivity without controlled trials.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 06](06-type-system-and-static-guarantees.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
