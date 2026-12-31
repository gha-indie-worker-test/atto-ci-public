---
layout: whitepaper
title: "Translation Validation Across Compiler Backends"
permalink: /whitepapers/35-translation-validation.html
description: "Independent implementations are valuable only if their observable semantics agree where they claim support."
---

# Translation Validation Across Compiler Backends

**Technical Papers · Paper 35 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Independent implementations are valuable only if their observable semantics agree where they claim support.

## The AttoLang direction

Compare a common typed corpus, normalized facts, diagnostics and guest outputs; validate transformations where a formal relation exists. Shared bugs remain possible.

<figure class="wp-figure">
  <img src="/whitepapers/assets/35-translation-validation.svg" alt="Semantic preservation between compiler stages: Reference semantics or IR; Candidate lowering / optimization; Observable equivalence check. Compare permitted outcomes; Reject or investigate counterexamples." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/35-translation-validation.svg" aria-label="Open full-size SVG diagram for paper 35">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Consider a checked arithmetic expression lowered to a backend-specific intermediate form. The source has a defined value or failure outcome. Translation validation compares the candidate with a reference under explicit assumptions, including the overflow case. This is narrower than proving the entire compiler and must disclose which transformations and inputs are covered.

## How translation validation is done in practice

- **The idea.** Pnueli, Siegel and Singerman (*Translation Validation*, TACAS 1998) proposed checking each compiler run rather than proving the compiler: after compiling, a validator proves that this output implements this input.
- **CompCert**, the formally verified C compiler, uses verified validators for some passes (such as register allocation and instruction scheduling) instead of verifying the pass itself. A validator is often far simpler than the pass it checks.
- **Alive2** validates LLVM optimisations and is run on LLVM's own unit tests, where it has found many bugs.
- **Differential testing.** Csmith and YARPGen generate random programs and compare the outputs of different compilers and optimisation levels. This finds bugs, but it cannot find a bug that all compilers share, for example one in a shared front end or a shared misreading of the specification.

Atto's multi-backend evidence is differential. The same `.atto` programs and golden files run on each backend: the actor-heap goldens v1–v3 are byte-identical across LLVM, Rust, .NET and Java, and AttoIndex's parity check compares the semantic facts each compiler emits. Agreement between backends is evidence of consistency, not of correctness against the specification.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Validation scope | Name source and target representations, observables and supported subset. | A broad correctness claim may exceed the validator's modeled language. | List included and excluded constructs with test cases. |
| Reference semantics | Use a small documented semantics or reference implementation with its own tests. | Using the same erroneous lowering as the oracle can mask bugs. | Seed deliberate semantic mutations and verify detection. |
| Observable behavior | Define equivalence or refinement for permitted nondeterminism. | Comparing exit codes alone may miss incorrect stdout or resource effects. | Use fixtures with distinct observable effects. |
| Numeric lowering | Encode the specified arithmetic contract in validation obligations. | Target undefined behavior can invalidate an otherwise plausible proof. | Check boundary values and candidate preconditions. |
| Control flow | Preserve valid paths and defined failure transitions. | An optimization may remove a reachable cleanup path. | Compare control-flow examples with normal and exceptional exits. |
| Memory and ownership | Require preservation of lifetime and effect obligations in the modeled subset. | Eliminating storage can accidentally eliminate required cleanup. | Test moves, borrows and observable destructors. |
| Concurrency boundary | State the trace or refinement contract and environmental assumptions. | Sequential equivalence cannot establish concurrent actor correctness. | Validate bounded message traces separately where supported. |
| Solver limits | Treat unresolved obligations as unverified rather than success. | A timeout interpreted as pass creates false evidence. | Test unsupported theories and enforced timeout outcomes. |
| Counterexamples | Preserve minimized examples and add regressions at the correct layer. | Discarding an unexplained counterexample can hide a compiler defect. | Replay each counterexample against reference and candidate. |
| Compiler integration | Pin validator and compiler versions and protect against stale cached results. | Validation receipts may refer to a different candidate revision. | Change a candidate transform and require a fresh result. |
| Cross-backend comparison | Use independent oracle cases and account for target-specific permitted behavior. | Agreement among backends can still be collectively wrong. | Include external or reference-semantic oracles. |
| Evidence | Publish coverage, unresolved results, exact revisions and executed guest tests. | A validated arithmetic pass does not establish whole-compiler correctness. | Keep separate evidence for formal validation, host tests and target execution. |

## A refinement relation, not merely equal output

Define a reference semantics R for a supported typed IR fragment and a candidate translation T into a target IR. For each admissible initial state and input, collect the observable trace: return value or classified failure, required effects in their defined order, cleanup obligations and termination behavior where modeled. For deterministic terminating fragments, require the same observable outcome and no target undefined behavior. For nondeterministic fragments, require that every candidate observation is permitted by the source contract under the same environment, plus a separate progress condition where the contract requires one. Trace inclusion alone can be vacuous for a candidate that never produces a trace.

Do not compare raw object addresses, host exception strings or scheduler timing when the language does not specify them. Conversely, do not normalize away error categories, required cleanup or effect ordering. Unsupported constructs must be declared before evaluation, not filtered after discovering mismatches. A validation success for one lowering does not certify the parser, type checker, runtime or linker.

## Worked obligation: a checked operation and cleanup edge

Consider a typed IR function with an owned resource, a checked addition, an observable action on success and cleanup on both the normal and failure exits. A proposed rewrite uses ordinary fixed-width addition and branches only on the wrapped value. At a maximal operand plus one, the reference takes the overflow edge and releases the resource; the candidate may perform the success action instead. Even if both ultimately return the same process exit code, their traces differ. The validation query must include failure classification and cleanup—not just the arithmetic bit pattern.

A validator should produce a small replayable witness containing input operands, path conditions and the first differing observation. Mutations should include removing an overflow guard, removing exceptional cleanup, swapping two ordered effects and introducing target undefined behavior. A solver timeout must be an explicit unresolved verdict, not a silent skip. For loops, a bounded unrolling result must name the bound; an unbounded claim requires invariants or a suitable simulation proof.

## A proposed evidence record

```yaml
fixture_id: checked-add-cleanup-v1
spec_revision: pinned-editor-draft
compiler_head: null
compiler_tree: null
backend: unspecified
target: unspecified
mode: unspecified
source_ir_digest: null
candidate_ir_digest: null
validator_version: null
assumptions_digest: null
verdict: NOT_EXECUTED
guest_receipt: null
```

This is a schematic record, not a real receipt. A completed record should additionally bind the fixture digest, toolchain identity, validator resource limits, exact artifact digest and executed command. Record whether the solver checked unsatisfiability, produced a counterexample, timed out, or did not support the construct. Store guest outcome separately from proof outcome. Cache entries must be invalidated when either IR, assumptions, spec revision or validator changes. Replaying a report against a different compiler head is not evidence for the new head.

## A backend qualification ladder

| Layer | Evidence to collect | Does not establish |
|---|---|---|
| Front end | Stable diagnostic categories and typed facts | Correct generated code |
| IR transformation | Scoped refinement check and mutation controls | Full compiler soundness |
| Host runtime | Executed lifecycle and failure tests | Guest ABI conformance |
| Guest execution | Exact artifact, expected and actual trace | Unbounded proof |
| Cross-backend suite | Same fixture and independent oracle per target/mode | Untested feature parity |

The [pinned conformance editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/conformance.md) specifies a fixture/evidence direction and a multidimensional parity scoreboard. Its listed targets are historical to that draft, not a current exhaustive roster. A current release should enumerate each participating implementation and supported profile rather than infer qualification from repository existence. Agreement between two compilers is useful differential evidence, but both can share an erroneous semantic assumption. An independent oracle, mutation tests and documented exclusions are necessary to make the evidence informative.

## Evidence status

Bind receipts to source and compiler revisions, report unsupported cases, and separate host from guest execution. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 10](10-performance-and-conformance.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

