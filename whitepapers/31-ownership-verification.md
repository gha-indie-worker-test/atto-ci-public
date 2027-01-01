---
layout: whitepaper
title: "Formal Verification of Ownership and Borrowing"
permalink: /whitepapers/31-ownership-verification.html
description: "Memory safety requires rules that survive control-flow joins, loops, suspension and transfer, not just straightforward examples."
---

# Formal Verification of Ownership and Borrowing

**Technical Papers · Paper 31 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Memory safety requires rules that survive control-flow joins, loops, suspension and transfer, not just straightforward examples.

## The AttoLang direction

Track owner identity, generation, borrow exclusivity and outlives constraints; reject uncertain cases or use a documented safe representation.

<figure class="wp-figure">
  <img src="/whitepapers/assets/31-ownership-verification.svg" alt="Ownership transitions and proof obligations: Typed source and places; Ownership dataflow; Validated lifetime and transfer. Reject invalid aliases; Check lowering preserves rights." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/31-ownership-verification.svg" aria-label="Open full-size SVG diagram for paper 31">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Suppose a local buffer is moved into an actor mailbox. The sender must not subsequently read or destroy that buffer as owner. A rejected send needs a defined ownership outcome rather than silently losing the buffer. A borrow created before transfer must not remain usable if the transfer invalidates its rights. This example requires both static and runtime obligations.

## How ownership and borrowing have been verified elsewhere

- **RustBelt** (Jung et al., POPL 2018) proved in Coq/Iris that Rust's type system is sound, and that a set of standard-library types using `unsafe` code (such as `Arc`, `Mutex` and `Cell`) keep that soundness.
- **Stacked Borrows** (POPL 2020) and its successor **Tree Borrows** (PLDI 2025) define which aliasing patterns `unsafe` Rust may use. The Miri interpreter checks programs against them at run time.
- **Polonius** is a reformulation of Rust's borrow checker as Datalog-style rules over loans and program points. It accepts some correct programs that the current checker rejects, and it is being integrated into rustc.
- **Verifiers for Rust code** build on ownership to make proofs simpler: Prusti (Viper), Creusot (Why3), Verus (SMT) and Kani (bounded model checking with CBMC, used by AWS on Firecracker and s2n-quic).

For Atto, the borrow rules are checked by a separate master checker, atto-borrow-checker.rs, at two levels:

- **Shared graph corpus (L1).** It runs against the Java, Rust and LLVM checkers.
- **Per function on real `.atto` sources (L3).** Each compiler exports its own verdict plus a canonical MIR, and the master re-verifies it.
  - Java has an exporter (java #3936, extended to loops, Copy assignment and `break`/`continue` in #4077 and #4090). On a 1,150-file corpus, it exports 889 functions and 888 agree, 13 of them as rejections. In the other one Java is stricter than the master. Of the 889, 770 only use scalars. The remaining 119 have at least one loan (101), class owner (58) or move (13).
  - LLVM has one too (llvm #2674, corrected in #2686). It exports 1,419 functions from real sources and 1,416 agree, but 1,290 of them only use scalars and only 2 of the agreements are rejections. The stronger evidence is 15 programs written to test moves, loans, loops and branches: both checkers accept the same 7 and reject the same 8, with the same error families.
  - .NET and Cranelift have no general ownership checker yet, only bounded scalar profiles.

The master also plans drops: `panic_drops` lists which owners must be dropped at each panic site, in LIFO order (#144). Its planner classifies the fields of an actor state upgrade (carry, initialise, drop, needs a handler), and the native heap migration that executes the plan is llvm #2146.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| State vocabulary | Define the abstract states and legal transitions precisely. | An ambiguous moved state can permit later use or double destruction. | Check transition examples and compile-fail cases. |
| Move semantics | Specify partial moves and reinitialization behavior. | A field move may leave an enclosing destructor reading moved storage. | Test whole and partial moves through cleanup. |
| Shared borrows | Prevent mutation or destruction that invalidates active read borrows. | A mutable alias can violate the assumptions of a read borrow. | Test overlapping shared reads with forbidden writes. |
| Mutable borrows | Track borrowed places and access conflicts. | Two aliases can write the same state concurrently. | Generate overlapping and disjoint place examples. |
| Lifetime inference | Propagate lifetime constraints across calls, joins and captures. | A reference may escape via a returned closure. | Test closure escape and function-result lifetimes. |
| Control-flow joins | Merge abstract facts conservatively and require valid state on each possible path. | One branch may use a value moved by another possible path. | Generate conditional moves and loop backedges. |
| Suspension | Respect frame lifetime, pinning and cancellation obligations. | A resumed task can access expired storage. | Test suspension, cancellation and actor handover. |
| Mailbox ownership | Define linearization and cleanup on every send outcome. | Send-close races can create missing or duplicate owners. | Model admission interleavings and instrument guest ownership. |
| Foreign boundary | Require explicit contracts, validated adapters and lifetime restrictions. | A foreign callback can escape the borrow checker. | Test retained callbacks and invalid adapter inputs. |
| Compiler lowering | Validate transformations that change storage, alias or cleanup structure. | An optimization can reintroduce an alias rejected at source level. | Compare intermediate obligations and guest behavior. |
| Formal model | State bounds, abstraction, initial conditions and environment assumptions. | A proof about the model may omit relevant runtime behavior. | Publish checked properties and reproducible counterexamples. |
| Conformance | Require positive, negative and cleanup fixtures per backend. | One successful compile cannot establish absence of lifetime faults. | Record exact source, toolchain, guest outcome and sanitizer coverage where available. |

## An operational model of ownership

Model a mutable region by a stable identity r and allocation generation g. A capability identifies a place within that region, its access rights and the lifetime during which those rights may be exercised. The generation is an abstract freshness witness, not a requirement that every backend store a counter in every pointer. Region identity must survive relocation; two different variable names do not imply distinct regions.

| Transition | Necessary precondition | Abstract result |
|---|---|---|
| Allocate | Fresh region identity/generation | One owning capability |
| Read borrow | Live readable region; no conflicting writer | Shared read loan; owner cannot invalidate referent |
| Write borrow | Live exclusive authority; no overlapping loan | Exclusive loan; conflicting owner access suspended |
| End loan | Loan live, with no surviving derived loan | Restore rights when remaining constraints allow |
| Take | Live owner; no incompatible loan | Consume source ownership and establish destination ownership |
| Reclaim | Destruction authority and no surviving loan | Region retired; old capabilities invalid |

A reborrow derives authority from an existing loan, rather than manufacturing a second independent capability. Distinct fields may be treated as disjoint only when the place analysis can establish non-overlap, including index projections and aliases through dereference. A mutable borrow of a field must not coexist with access to an overlapping aggregate.

For a minimal proof target, maintain the following invariants after every transition: (1) exactly one destruction authority for each live exclusively owned region, including authority temporarily held in transit; (2) overlapping loans never include a writer alongside another independent loan; (3) every usable capability denotes a live generation; (4) retired regions cannot regain authority through stale references. Immutable shared ownership needs a separate model, since its reclamation rule is not unique mutable ownership.

## Flow-sensitive analysis and a counterexample

Consider an abstract control-flow graph (not AttoLang syntax):

```text
entry: own buffer
if condition:
    transfer buffer
else:
    inspect buffer
join:
    inspect buffer
```

At the join the possible states include both Owned and Moved. A must-valid analysis rejects the final inspection; a may-own analysis alone is insufficient. Represent initialization per place, merge possible states by union and allow an access only if its preconditions hold for every incoming state. Iterate to a fixed point on loop backedges. If a loop transfers a value, the next iteration must reinitialize it before another access. Exceptional successors, partial moves and destructor paths must participate in the same computation. Conservative rejection is sound for this abstraction but can reject safe code; path refinement is an improvement only when its predicates are justified.

## Suspension and cross-domain transfer

A continuation holding a borrow needs both a live referent and an exclusivity proof throughout suspension. Pinning a frame prevents relocation under an applicable implementation contract; it does not prevent a competing actor turn from modifying the referent. A cancellation edge must retire loans and release owned values without racing a resumed continuation. A foreign callback is another possible escape edge, even if its host type contains no explicit lifetime.

A mailbox transfer should be modeled as a transaction over authority: sender-owned, reserved/in-flight, receiver-owned or a documented failure disposition. Admission and close must agree on which transition wins. A failure result does not automatically imply ownership returned to the sender; that must be defined by the API contract. Test cancellation both before and after the linearization point and require exactly one eventual cleanup authority. Never infer safety from garbage collection, reference counting or a successful copy alone.

## Verification strategy and limits

The proof plan is induction over transitions: check the fresh initial state, assume the invariants before each transition, and show they hold afterward. A finite model with two regions, two actors, nested loans, reuse of a retired slot and one suspended continuation is a useful first counterexample search, not a proof for unbounded heaps. Mutate the model to allow a stale-generation dereference, move with an active loan, or duplicate rejection cleanup; each mutation should be detected. Refine the compiler's place/loan dataflow and runtime transfer linearization to this abstraction before claiming soundness for generated code. FFI and weak-memory behavior require separate assumptions and checks.

The pinned [language editor's draft, section 5](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/language.md#5-ownership-and-memory-safety) and [compiler/runtime contract, section 5](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#5-ownership-and-allocation-across-managed-and-native-runtimes) motivate referent-level reasoning across managed and native targets. They are proposed contracts, not certificates; this paper's transition system is a research abstraction, not a newly ratified ownership syntax.

## Evidence status

Exercise cyclic control flow, stale handles, overlapping writes and negative controls; prove only the modeled property. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 03](03-memory-ownership-and-zero-gc.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

