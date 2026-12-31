---
layout: whitepaper
title: "Escape Analysis, Stack Allocation and Allocation Elimination"
permalink: /whitepapers/29-escape-analysis.html
description: "If a value cannot outlive its scope, allocating it on the heap may be unnecessary."
---

# Escape Analysis, Stack Allocation and Allocation Elimination

**Technical Papers · Paper 29 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

If a value cannot outlive its scope, allocating it on the heap may be unnecessary.

## The AttoLang direction

Track escape through returns, captures, calls, actor sends and suspension. Allocate on stack or in a region only with sound lifetime evidence; conservative fallback is valid.

<figure class="wp-figure">
  <img src="/whitepapers/assets/29-escape-analysis.svg" alt="Lifetime-aware allocation optimization: Source allocation; Escape and effect analysis; Safe representation decision. Proven local: optimize; Uncertain: retain original storage." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/29-escape-analysis.svg" aria-label="Open full-size SVG diagram for paper 29">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Scope and worked example

A function constructs a pair and immediately consumes both fields. Scalar replacement may retain only the fields when identity and destruction are not observable. Returning the pair, passing it to another actor, or capturing a field in an asynchronous callback changes its lifetime requirements. Allocation elimination must preserve initialization and cleanup effects.

## How other compilers eliminate allocations

- **HotSpot C2** performs escape analysis with scalar replacement (on by default since JDK 6u23). An object that never escapes a compiled method is replaced by its fields in registers. The decision depends on inlining, so it can change between runs and JVM versions.
- **GraalVM** uses *partial* escape analysis (Stadler et al., CGO 2014). It can remove an allocation on the paths where the object does not escape and allocate it only on the path where it does.
- **Go** decides at compile time whether each value lives on the stack or the heap. `go build -gcflags=-m` prints the decisions, which makes them reviewable, but they can change between compiler versions.
- **.NET** began stack-allocating some objects that do not escape (notably boxed values) in .NET 9, and extended this to small arrays and delegates in .NET 10.
- **LLVM** runs SROA (scalar replacement of aggregates) on stack slots. C++14 allows a compiler to merge or remove `new`/`delete` pairs, and Clang does so.

All of these are optimisations. If the analysis fails, the program still runs but allocates. Atto's design makes the no-allocation property something the compiler checks and reports rather than a hidden optimisation.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Escape boundaries | Distinguish lexical scope, frame, suspended continuation and actor arena. | A local variable can survive its apparent scope through capture. | Check examples that cross each relevant boundary. |
| Returns | Use storage or transfer representation that remains valid for the caller. | Returning a reference to expired stack storage is invalid. | Test returned owners and reject invalid borrowed returns. |
| Known calls | Account for aliasing, callbacks, exceptional exits and retention. | An incomplete summary may miss an escaping argument. | Compare calls with retaining and non-retaining implementations. |
| Unknown calls | Conservatively retain safe storage unless a sound contract proves otherwise. | Optimizing through an unknown callback may introduce use-after-free. | Use a test foreign function that retains an argument. |
| Closures | Track capture mode and closure lifetime; preserve ownership restrictions. | A closure stored in a mailbox can refer to expired locals. | Execute escaping closures after the original frame ends. |
| Suspension | Place retained values in valid continuation storage and respect pinning. | Reusing a stack slot before resume may corrupt the value. | Test suspended frames under scheduling and cancellation. |
| Actor transfers | Ensure representation survives until delivery or queue disposal. | A receiver cannot safely read a sender's expired stack. | Test send acceptance, rejection and closure paths. |
| Effects and cleanup | Preserve required ordering, exceptions and resource release. | Eliminating storage may incorrectly eliminate an external handle close. | Compare effect logs with optimization enabled and disabled. |
| Scalar replacement | Prove required field accesses, identity and alias behavior remain valid. | An address-taking operation can invalidate the transformation. | Test positive products and negative identity-observing cases. |
| Stack growth | Consider frame size, recursion depth and target stack limits. | A faster non-recursive benchmark can hide stack exhaustion. | Measure recursive and large-product workloads. |
| Intermediate representation | Represent alias and lifetime constraints explicitly; invalidate stale summaries. | A branch that escapes can be ignored by an unsound merge. | Test joins, loops and changed callee summaries. |
| Translation validation | Compare optimized and unoptimized guest outputs and effect traces. | A host compiler optimization does not establish source-language ownership validity. | Retain exact target receipts and report rejected candidates. |

## Escape facts are relative to a storage boundary

A value can escape a lexical block without escaping its function activation, or escape a function activation while remaining within its actor domain. A suspended continuation can outlive a native stack frame. A message can outlive the sender's actor. Therefore a single boolean escapes flag is inadequate for selecting storage. Track possible destinations and the lifetime relation between them.

Use a conservative points-to graph over abstract allocation sites, fields, parameters and roots. Roots include return values, actor state, mailbox payloads, closure environments, foreign retained references and suspension frames. An edge means a value may reach another location through an alias or field. Propagate escape obligations to a fixed point through reachable edges, including exceptional exits. Merge possible edges at control-flow joins by union. A flow-insensitive graph is a safe starting point only if it includes every possible relevant reference; finer path-sensitive facts can improve precision without changing the safety condition.

| Possible escape | Candidate placement | Required evidence |
|---|---|---|
| No identity or address observation | Scalar fields or registers | Effects and field accesses preserved |
| Within an unsuspended activation | Frame storage | No surviving borrow or retained callback |
| Across suspension | Continuation-owned storage | Valid lifetime through resume and cancellation |
| Actor-local persistent reference | Actor-owned allocation | Region outlives every reference |
| Transfer to mailbox | Transfer-capable storage or safe copy | Payload lifetime and ownership disposition preserved |
| Unknown retained foreign reference | Conservative representation or rejection | Explicit adapter lifetime contract |

An unknown callee must not be assumed non-retaining just because its source signature is a borrow. A language-level non-escaping borrow rule can justify that property for verified code, whereas foreign or unchecked code needs a trusted contract or a conservative boundary. The [language editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/language.md#5-ownership-and-memory-safety) motivates referent-level ownership rather than variable-storage reasoning.

## Worked IR example: scalar replacement

Consider an abstract typed intermediate representation, not AttoLang syntax:

```text
p = allocate Pair
initialize p.x = input
initialize p.y = 7
answer = checked_add(p.x, p.y)
destroy p
return answer
```

If Pair has no observable identity, retained address or required destructor effect, a candidate representation can replace its fields by scalar values. It must still preserve any observable initialization failure, checked-add failure, required cleanup and allocation-failure behavior admitted by the source contract. Whether allocation failure is observable or whether a resource-budget contract charges logical allocation is a specification question, not a free optimization assumption. Removing the storage does not authorize removing a destructor that closes an external resource.

Now add an alternative branch that stores a reference to p in a callback environment and registers the callback with a host. The join must retain the possible escape unless an established predicate excludes the branch. If the callback outlives the activation, a native stack slot is invalid even when the other branch is entirely local. A sound checker can retain the allocation or reject the unsafe source according to the contract; profitability is secondary.

## Interprocedural summaries and invalidation

A proposed summary for each callable records which arguments may escape to each destination, whether returns alias arguments, whether a callback can retain references, and which failure or suspension paths affect cleanup. For recursive call graphs, compute summaries over strongly connected components until a conservative fixed point. Dynamic dispatch must include all admissible targets or use a justified guarded specialization. Hot replacement invalidates assumptions about the callee unless the stable interface explicitly guarantees the relevant summary; old optimized callers cannot silently retain stale lifetime assumptions.

Store summary identities in incremental dependency keys. A change from inspect-only to retained callback must invalidate dependent stack-allocation decisions even if parameter types and return types do not change. See [Paper 48](48-incremental-compilation.html) for dependency-aware recompilation and [Paper 31](31-ownership-verification.html) for lifetime proof obligations.

## Verification and profitability are separate

Validate candidate IR against reference semantics on a supported subset, including exceptional edges, effect traces, destructor counts, identity comparisons and resource outcomes. Proposed negative controls introduce a hidden alias in one branch, retain a callback argument, remove exceptional cleanup, or reuse a continuation slot before resume. The verifier or independent regression suite should detect each. General soundness requires a proof that the graph overapproximates all possible observable references, including calls and foreign boundaries.

Measure allocated objects, charged and physical bytes, frame size, recursion limits, register pressure, code size and end-to-end latency. A stack optimization may increase stack growth, and scalar replacement may cause register spilling. Managed execution can require deoptimization materialization; native AOT may use different representations. Compare optimized and unoptimized actual guests for each supported backend before reporting any allocation reduction. See [Paper 35](35-translation-validation.html).

## Evidence status

Compare optimized and reference semantics, including escaping closures and cancellation; measure allocation reduction. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 02](02-compiler-architecture.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

