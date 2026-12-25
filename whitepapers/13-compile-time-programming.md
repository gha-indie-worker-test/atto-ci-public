---
layout: whitepaper
title: "Generics, Macros and Compile-Time Programming"
permalink: /whitepapers/13-compile-time-programming.html
description: "AOT does not mean giving up abstraction. Specialization and explicit macro expansion can produce static code without runtime compilation."
---

# Generics, Macros and Compile-Time Programming

**Technical Papers · Paper 13 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

AOT does not mean giving up abstraction. Specialization and explicit macro expansion can produce static code without runtime compilation.

## The AttoLang direction

Specify hygiene, expansion limits, stable diagnostics and deterministic specialization; reject unsupported dynamic operations rather than silently adding a JIT.

<figure class="wp-figure">
  <img src="/whitepapers/assets/13-compile-time-programming.svg" alt="Bounded compile-time computation: Parsed generic or expansion; Typed compile-time evaluation; Validated generated representation. Deterministic inputs and budgets; Normal type and ownership checking." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/13-compile-time-programming.svg" aria-label="Open full-size SVG diagram for paper 13">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Consider a generic fixed-size buffer whose element type and capacity are compile-time arguments. The compiler validates both before specializing a representation. A generated expression must still pass the ordinary type and ownership checker. A compile-time program that attempts unbounded recursion or unavailable I/O should fail with a diagnostic rather than silently extending compiler authority.

## Generic parameters

Generics abstract over types or other explicitly supported parameters.

- **Design obligation:** Validate kinds, constraints and argument arity before specialization.
- **Failure mode:** An invalid substitution can defer an error until backend lowering.
- **Proposed evaluation:** Test valid and invalid instantiations with source diagnostics.


## Defaults

Default generic arguments can depend on preceding arguments if specified.

- **Design obligation:** Resolve dependencies in a deterministic order and reject cycles.
- **Failure mode:** A default may refer to an unavailable or recursively defined parameter.
- **Proposed evaluation:** Test explicit overrides, dependencies and cyclic defaults.


## Monomorphization

Specializing generics may produce distinct machine-level instances.

- **Design obligation:** Define instance identity and cache keys from semantic arguments.
- **Failure mode:** Duplicate specialization may inflate code or produce inconsistent symbols.
- **Proposed evaluation:** Measure code size and verify equivalent instantiations are reused where legal.


## Compile-time evaluation

Some expressions may be evaluated before guest execution.

- **Design obligation:** Restrict inputs and effects according to a documented compile-time contract.
- **Failure mode:** Using host time or ambient environment can make builds non-reproducible.
- **Proposed evaluation:** Repeat builds with varied unrelated host state.


## Resource budgets

Compile-time computation consumes compiler time and memory.

- **Design obligation:** Bound recursion, steps, allocations and generated output with diagnostics.
- **Failure mode:** A small source can otherwise trigger excessive expansion.
- **Proposed evaluation:** Test limits and deterministic failure behavior.


## Macros

Syntactic generation is distinct from typed compile-time computation.

- **Design obligation:** Specify expansion order, accepted inputs and generated source mapping before claiming support.
- **Failure mode:** Unrestricted textual substitution may capture unintended names.
- **Proposed evaluation:** Use nested scopes and deliberate name collisions in tests.


## Hygiene

Generated bindings should have well-defined name-resolution behavior.

- **Design obligation:** Track generated identities or explicit capture where the macro contract allows it.
- **Failure mode:** An expansion may accidentally change the meaning of a user variable.
- **Proposed evaluation:** Check equivalent programs with renamed local identifiers.


## Diagnostics

Errors in generated code need useful source provenance.

- **Design obligation:** Maintain expansion traces and distinguish original and generated locations.
- **Failure mode:** A diagnostic can point only to inaccessible generated text.
- **Proposed evaluation:** Trigger type and ownership errors inside expansions.


## Ownership

Generated code must obey the same ownership rules as handwritten code.

- **Design obligation:** Run semantic checks after substitution and expansion.
- **Failure mode:** Compile-time generation must not bypass move or borrow restrictions.
- **Proposed evaluation:** Generate both valid transfers and invalid alias cases.


## Arithmetic

Constant folding must match the specified target-independent numeric contract.

- **Design obligation:** Use checked evaluation and defined conversions where required.
- **Failure mode:** Host integer overflow may disagree with guest behavior.
- **Proposed evaluation:** Compare compile-time and runtime boundary results.


## Caching

A reusable compile-time result depends on source, arguments and approved inputs.

- **Design obligation:** Include semantic dependency identity in cache keys and invalidate on changes.
- **Failure mode:** Stale cached expansion can conceal changed constraints.
- **Proposed evaluation:** Modify a transitive dependency and compare clean and incremental builds.


## Evidence

Generic, macro and evaluator support can differ by backend.

- **Design obligation:** Require source diagnostics and executed specialization fixtures separately.
- **Failure mode:** Parsing an expansion does not prove correct generated guest behavior.
- **Proposed evaluation:** Publish exact compiler receipts and unsupported cases.

## Specialization as a semantic transformation

A generic declaration describes a family of typed programs. A compiler may specialize each required instance, share code using an appropriate representation, or combine these approaches where the target permits them. Ahead-of-time compilation constrains when executable code is produced, not whether source abstractions are available. Monomorphization is a strategy rather than a universal semantic requirement.

A candidate instance identity includes the declaration's resolved identity, canonical type and constant arguments, relevant semantic options and dependency identities. Target-specific layout and code-generation choices belong in the appropriate downstream keys. Do not identify an instance solely by its textual spelling: aliases or defaults can resolve to equivalent arguments, and identical-looking names can denote different declarations.

## Worked example: dependent generic defaults

Consider a language-neutral generic signature with parameters A, B defaulting to A, and C defaulting to B. An invocation supplying only A = Integer resolves all three to Integer under this illustrative preceding-parameter rule. Supplying B = Boolean changes the default of C to Boolean. An explicitly supplied C overrides its default. A candidate implementation should resolve named and positional arguments according to the actual grammar, diagnose duplicates and unknown names, and validate constraints after substitution.

A dependency cycle among defaults cannot be resolved by arbitrary evaluation order. The language may restrict defaults to earlier parameters or specify another acyclic resolution discipline. In either case, unresolved or invalid defaults must produce a defined diagnostic. This example does not establish the exact supported surface syntax.

Changing the default of B can affect callers that omit it even if their source text and the exported function name are unchanged. Cache invalidation must track the default and constraint dependencies, including nested instantiations. See [Paper 48](48-incremental-compilation.html) and [Paper 45](45-semantic-indexing.html).

## Compile-time execution and expansion boundaries

Separate parsing and hygienic syntax expansion from typed compile-time evaluation and specialization. Generated code must enter the ordinary name-resolution, type, ownership and effect checks. An expansion cannot grant authority that the original compilation did not have. A macro implementation that introduces a temporary identifier must preserve binding identity rather than accidentally capture a user binding with the same spelling.

| Mechanism | Required contract |
|---|---|
| Generic substitution | Kinds, constraints, defaults and resolved identity |
| Syntax generation | Expansion order, hygiene and source provenance |
| Constant evaluation | Numeric semantics, accepted inputs and effects |
| Specialization | Instance identity, representation and recursion limits |
| Diagnostics | Stable source ranges and expansion backtrace |

Compile-time evaluation should have explicit budgets for steps, recursion, allocation and generated output. A finite recursion depth alone does not bound a wide expansion tree. For an illustrative binary expansion tree with depth 20, the number of nodes can reach 2,097,151 if every node expands twice until the final level. This motivates a total-work budget alongside a depth limit. Budget exhaustion must be a diagnostic rather than an unhandled compiler failure.

A reproducible build should record all authorized compile-time inputs, including any explicitly permitted external files or configuration. Ambient time, randomness and environment state cannot be silently treated as deterministic inputs. A cache key that omits one permitted input can return stale generated code; refusing undeclared input is a valid restricted profile.

## Proposed verification corpus

Exercise equivalent explicit and defaulted instantiations, named-argument reordering where allowed, invalid constraints, recursive specializations, shadowed macro names and generated ownership violations. Compare compile-time arithmetic with the corresponding guest operation under the declared numeric semantics, including failure ordering. Introduce a captured temporary, omit a dependency in the instance cache or bypass the generated-code checker as negative controls.

Measure compile latency, number of distinct instances, artifact size, peak compiler memory and actual guest behavior across declared targets. Distinguish unsupported macros or dynamic features from supported generic abstraction. A target does not acquire a runtime JIT merely because its compiler evaluates a restricted expression at build time. See [Paper 29](29-escape-analysis.html) and [Paper 34](34-safe-arithmetic.html). No new macro system, syntax or backend support is asserted here.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test expansion reproducibility, type soundness, code size and compile-time budgets.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 05](05-portable-aot-and-backends.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
