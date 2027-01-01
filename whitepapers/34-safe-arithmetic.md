---
layout: whitepaper
title: "Provably Safe Arithmetic and Compiler Optimizations"
permalink: /whitepapers/34-safe-arithmetic.html
description: "Optimization must preserve overflow and error behavior, not only mathematical results."
---

# Provably Safe Arithmetic and Compiler Optimizations

**Technical Papers · Paper 34 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Optimization must preserve overflow and error behavior, not only mathematical results.

## The AttoLang direction

Use widened or checked reasoning for bounds and prove transformation equivalence under exact integer semantics. Reject unsafe rewrites when preconditions cannot be established.

<figure class="wp-figure">
  <img src="/whitepapers/assets/34-safe-arithmetic.svg" alt="Defined numeric semantics across lowering: Typed operation; Checked arithmetic contract; Backend result or error. Preserve boundary behavior; Validate optimizations against oracle." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/34-safe-arithmetic.svg" aria-label="Open full-size SVG diagram for paper 34">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A signed integer addition near its maximum representable value must follow the language's specified arithmetic contract. A compiler may lower a checked addition to a target instruction and an overflow test, but it cannot silently replace it with wrapping or undefined host behavior. Both success and failure outcomes need the same interpretation in optimized and unoptimized guest code.

## How other languages define arithmetic

- **Rust** panics on integer overflow in debug builds and wraps in release builds unless `overflow-checks` is enabled. Explicit methods (`checked_add`, `wrapping_add`, `saturating_add`, `overflowing_add`) choose a behaviour per operation.
- **Swift** traps on overflow by default; the `&+` family of operators wraps. **C#** wraps by default and traps inside `checked` blocks. **Java** always wraps `int` and `long`, with `Math.addExact` for checked arithmetic. **WebAssembly** integer operations always wrap, and integer division by zero traps.
- **C and LLVM.** Signed overflow is undefined behaviour in C. LLVM IR represents this with `nsw`/`nuw` flags that produce a *poison* value on overflow, which lets the optimiser assume overflow does not happen. A front end for a language with defined overflow must not set those flags.
- **Checking the optimiser.** Alive2 checks LLVM optimisations for correctness, and it has found many miscompilations. Csmith (PLDI 2011) found hundreds of bugs in GCC and LLVM by generating random C programs without undefined behaviour and comparing compilers.
- **Why it matters.** Ariane 5 flight 501 (1996) was lost when converting a 64-bit floating-point value to a 16-bit signed integer overflowed in software reused from Ariane 4.

Atto defines overflow per operation (checked by default, with explicit wrapping and saturating forms) and checks shift amounts against 0..63. A failed checked operation is an ordinary error (`ArithmeticOverflowError`, or `DivisionByZeroError` for division), which `try`/`catch` or `trap!` can handle. It is not a panic (language/numeric-semantics-v1; rs #2460). The checked-arithmetic examples run with identical host references on Java (#3550), Rust (#1880) and LLVM (#2120), and 12 verification-condition certificates are checked independently.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Integer domains | Specify representation-level range and conversion semantics at the language boundary. | A host integer may widen or wrap differently from the guest type. | Test minimum, maximum, zero and adjacent values. |
| Overflow behavior | Use the explicitly specified operation and preserve its result or error. | An optimizer can incorrectly remove an overflow check. | Compare boundary outcomes in every supported mode. |
| Addition and subtraction | Compute a valid result or defined failure without relying on undefined host behavior. | Evaluating an overflowing native signed expression can invalidate a check. | Use boundary pairs and independent wide-precision oracle. |
| Multiplication | Check representability using a sound lowering strategy. | A truncated product may be mistaken for an in-range result. | Test extreme operands, zero and mixed signs. |
| Division | Follow the specified division, remainder and error contract. | A native trap or host exception may differ from guest behavior. | Test zero divisors and minimum-value boundary combinations. |
| Shifts | Validate count range and define logical versus arithmetic shift semantics. | A target may mask an out-of-range count silently. | Test negative, width-sized and boundary counts. |
| Conversions | Distinguish checked conversion from any explicitly permitted truncation. | A host cast can silently discard high bits. | Compare conversions just inside and outside each range. |
| Constant evaluation | Evaluate constants using the same contract and diagnostics. | A folded expression may avoid the required runtime failure outcome. | Compare constant and nonconstant forms. |
| Optimization | Record sound preconditions and preserve checks where proof is absent. | A proof based on one control-flow branch may be applied to all branches. | Test joins, loops and adversarial boundary inputs. |
| Floating point | Specify permitted numeric modes and transformation assumptions. | Fast-math transformations may violate required reproducibility. | Compare special values and allowed rounding behavior. |
| Formal validation | Prove or exhaustively check bounded operation identities under explicit assumptions. | A model with mathematical integers may omit machine overflow. | Check counterexamples and relate bit-vector results to lowering. |
| Evidence | Record compiler flags, target, oracle and exact guest outcomes. | Compiling a checked operation does not prove its failure path. | Publish positive, negative and optimized/unoptimized receipts. |

## A precise candidate semantics for checked integers

For a signed w-bit operation, define L = −2^(w−1) and H = 2^(w−1)−1. Interpret operands as mathematical integers in [L,H], compute the mathematical result, and return Value(result) if representable, otherwise Overflow. Division by zero is a separate failure; signed minimum divided by −1 is overflow if the quotient must be representable. Unsigned arithmetic uses [0,2^w−1]. This is a model for an explicitly checked operation, not a decision about AttoLang's default operator, which the pinned [language editor's draft, section 10](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/language.md#10-compatibility-diagnostics-and-unresolved-specification-work) lists as unresolved.

| 8-bit signed example | Checked outcome | Why it matters |
|---|---|---|
| 127 + 1 | Overflow | Wrapping would produce −128 |
| −128 − 1 | Overflow | A truncated result appears positive |
| −128 × −1 | Overflow | Negation of signed minimum is not representable |
| −128 / −1 | Overflow | Some host instructions trap |
| 10 / 0 | DivisionByZero | Do not confuse with overflow |
| (127 + 1) − 1 | Overflow at addition | Reassociation can erase the first failure |

These tags are abstract observation labels, not prescribed error class spellings. For compound expressions, include evaluation order and any side effects in the reference model. Algebraic equality over mathematical integers does not imply checked-expression equivalence: replacing (x + 1) − 1 by x changes the outcome at H. Similarly, a range proof that holds only on one branch cannot justify check elimination after a join unless the remaining paths are proved safe.

## Solver obligation for check elimination

Let P encode path facts, S be the source checked operation and T the candidate lowering. Query whether an input satisfies P and produces distinct defined observations, or makes the target undefined for a source-defined input. An unsatisfiable query establishes the modeled equivalence only under P and the encoded semantics. A satisfiable query provides a counterexample; unknown or timeout means the optimization is not verified. A separate obligation proves that P itself is valid for all reaching executions. Check satisfiability of P to avoid vacuous success caused by contradictory path facts.

For signed addition, a widened mathematical sum can test the range; a bit-vector encoding can instead compare operand and result sign bits. For example, overflow occurs when both operands share a sign and the wrapped result has the opposite sign. The wrapped result is a validation intermediate, not the checked operation's success value when overflow is detected. Avoid modeling target poison or undefined behavior as an unconstrained but acceptable output.

## Lowering and differential evidence

Possible implementations differ: managed arithmetic may need explicit overflow checks, native LLVM lowering can use overflow-reporting intrinsics, and Wasm fixed-width operations generally wrap unless a check is emitted. A target trap or host exception still needs mapping into the language's specified observable failure contract. Optimizations must preserve observable cleanup and the first required failure rather than merely comparing numeric return values. Floating point needs separate rules for NaNs, signed zero, rounding and permitted reassociation; integer proofs do not certify floating-point transformations.

Begin with exhaustive small-width pairs for addition/subtraction/multiplication, boundary fixtures at production widths, and an independent arbitrary-precision oracle. Include constant-folded, runtime-dependent, optimized and unoptimized forms; record diagnostic and guest error categories separately. For a negative control, delete the overflow check and demand that the same suite detects 127 + 1 in the 8-bit model. Add a side-effect marker before and after a failing operation to detect reordering. Report each backend and mode separately, including unsupported operations and tests that never executed. See [Paper 35](35-translation-validation.html) for receipt binding and validator limits.

## Evidence status

Test signed minima, maxima, division edge cases and error order; use solver counterexamples to validate proof obligations. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 02](02-compiler-architecture.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

