---
layout: whitepaper
title: "The Actor Boundary Law: Isolation as the Build System"
permalink: /whitepapers/71-actor-boundary-law.html
description: "How a strict actor boundary in AttoLang could limit what must be recompiled, make formal verification compositional, and give live upgrade a well-defined unit."
---

# The Actor Boundary Law: Isolation as the Build System

**Technical Papers · Paper 71 · Version 0.2 · 31 December 2026**  
**Status:** Design thesis. The boundary rules are in the Atto specification and partly implemented. Actor-level compilation, actor contracts, proof receipts and actor-level deployment are proposals. Nothing here is a benchmark result.

> **No mutable reference crosses an actor boundary. So the actor can be the unit of ownership, compilation, verification and live upgrade.**

Atto gives every actor a private heap. That rule exists for memory safety, but it has two further consequences. A compiler can check one actor without reading the private code of the others, which should reduce how much an edit forces it to redo. A verifier can do the same, which should make proofs about large programs more tractable. This paper explains both, says where they stop, and separates what works today from what is proposed.

## 1. What the boundary must guarantee

The argument holds only if nothing leaks. Four rules carry it.

**The heap is private.** Each actor incarnation owns one heap, and only that incarnation's own turns may touch it ([specification, chapter 27](https://github.com/atto-lang/atto-spec/blob/main/spec/27-actor-heaps-stacks-and-hot-upgrade.md)). Separate heaps do not have to be separate physical pages, and code and frozen data can still be shared.

**Messages carry no aliases.** A payload is moved, copied, or shared frozen where both sides allow it. A borrow, a raw pointer, or a closure over mutable actor state may not be sent.

**Application messages have one way in.** An actor's `receive` takes exactly one `ActorMail<T>`, so the message type is visible to the compiler. Another actor holding an `ActorRef` cannot call the actor's methods directly ([chapter 5](https://github.com/atto-lang/atto-spec/blob/main/spec/05-actors-and-state.md)). Timers, lifecycle hooks and resumed work are further inputs, and a complete model has to include them.

**Exceptions are declared.** Foreign functions, shared frozen regions and inlined bodies all create dependencies that the heap rule does not cover. Each one has to be recorded, or the actor falls back to a wider unit.

<figure class="wp-figure">
  <img src="/whitepapers/assets/71-actor-boundary-law.svg" alt="Four separate cards labelled memory, compile, verify and deploy show different conventional units. An arrow labelled isolation law applied at the actor boundary leads to one actor boundary card for actor A that unifies an actor-owned heap, actor or protocol SCC compilation, a per-actor contract and cached certificate, and one content-addressed image with a generation upgrade transaction." width="1200" height="600" loading="lazy" decoding="async">
  <figcaption>Figure 1. One boundary doing four jobs. This is the design, not a description of a current compiler or runtime. <a href="/whitepapers/assets/71-actor-boundary-law.svg">Open full-size diagram (SVG)</a></figcaption>
</figure>

A library can offer mailboxes and supervision, but it cannot stop ordinary references from crossing them. That is why the rule belongs in the language.

## 2. Why it could make compilation faster

Packages and namespaces already divide a program for the compiler. They organise names, though, not memory. Two files in different namespaces can still share a mutable object, so ownership questions can reach across them. An actor boundary adds a division that private borrows cannot cross.

For a private edit to one actor, that means:

- Borrow and drop checking for its state stays inside it.
- Senders depend on its published message contract, not on its body. If the contract is unchanged, their checks can be reused. This is called early cutoff.
- Once the message types are resolved, the bodies of different actors can be checked in parallel, even when the actors message each other.

| Edit | What has to be redone |
|---|---|
| Private code in one actor | That actor |
| A message type, ownership mode, effect or public contract | That actor and every actor that depends on it |
| A shared helper that was inlined, or a specialised generic body | Every actor that embedded it |
| Private persisted state | That actor, plus its state migration |
| Compiler, target or runtime interface | Potentially everything |

<figure class="wp-figure">
  <img src="/whitepapers/assets/71-invalidation-boundaries.svg" alt="Left panel: a private implementation edit in actor A highlights only A while actors B, C and D remain unchanged, labelled one actor rebuilt, one proof checked and one image deployed. Right panel: an interface or schema change in A highlights A and protocol neighbours B and C, with a cycle A to B to A grouped as one protocol SCC; D is unaffected. A bottom note says packages distribute, namespaces name, actors isolate." width="1200" height="600" loading="lazy" decoding="async">
  <figcaption>Figure 2. A private edit stops at the actor. A protocol change reaches its neighbours, and actors whose declarations depend on each other are resolved as one group. The counts illustrate the design and were not measured. <a href="/whitepapers/assets/71-invalidation-boundaries.svg">Open full-size diagram (SVG)</a></figcaption>
</figure>

This is an argument about *incremental* builds. A first build still has to process everything, and a static target still has to relink. Optimising across actors can produce faster code, but it widens what the next edit invalidates. A program with most of its code in one actor gains little.

The requirement comes before the speed: an incremental build must accept, reject and behave exactly as a clean build would ([incremental build proposal](https://github.com/atto-lang/atto-spec/blob/main/proposals/incremental-compilation-unit-boundaries-v1.md)).

## 3. Why it helps formal verification

Formal verification means proving that a program meets a stated property for every input the proof covers, instead of testing some of them. Much of the difficulty is interference: what else could have changed this value?

### 3.1 Compared with classes on a shared heap

Classes can be verified, and tools do it. But an ordinary object may be reachable through any number of references, so a proof about one object first has to establish who else can modify it. Ownership annotations, separation logic and alias analysis exist largely to recover that boundary.

An Atto actor starts with it. If the boundary rules hold, no other actor can change its state, so its proof does not need to look at their heaps.

| Question a proof must answer | Class on a shared heap | Atto actor |
|---|---|---|
| Who can modify this state? | Any code holding a reference, unless restricted | Only the actor's own turns |
| Where do outside requests arrive? | Any public method | `receive`, with a typed message |
| What must be known about the callers? | Often their aliasing behaviour | The message contract |
| Can two operations overlap? | Depends on callers and locks | Yes by default; one live receive at a time in a `serial` actor |

Classes and structs remain useful inside an actor. The actor adds an outer limit on what their proofs must consider.

### 3.2 An actor is a state machine

An actor has a state, takes a message, and produces a new state and some effects. That is a transition system, whether or not the programmer names the states. It need not be finite: the heap, the mailbox and suspended work are all part of the state.

For a serial actor, a receive that never suspends can be treated as one step, provided nothing observes it halfway. Proving that a property `I` always holds then takes two arguments:

```text
I(initial state)
I(state)  and  valid(state, message)  and  step(state, message, next, effects)
    implies  I(next)
```

By induction, `I` holds in every reachable state, however many messages arrive. Showing that an unpaid order can never ship has this shape. So does showing that a balance never goes below zero.

### 3.3 One entry point does not mean one at a time

Atto actors are concurrent by default. When a receive suspends, another may run. A `define serial actor` allows one live receive at a time, including while it is suspended. This matters more to a proof than the number of entry points does.

The following uses the target syntax from chapter 5. Assume every `amount` is positive.

```atto
define actor Account as
  state {
    let int balance: 100
  }

  receive(ActorMail<Withdraw> message) -> void ::
    val amount = message.value.amount
    val seen = self.handle_state(critical-read |s| -> s.balance)

    await record_audit(amount)      // another receive can run here

    self.handle_state(critical-write |s| -> {
      if seen >= amount {
        s.balance = seen - amount   // wrong: seen may be out of date
      }
    })
  end
end
```

Two withdrawals of 100 can both read 100, and both succeed. Each access to the state is properly guarded, so there is no data race. The program is still wrong. The repair is to check and subtract in one critical section:

```atto
self.handle_state(critical-write |s| -> {
  if s.balance >= amount {
    s.balance = s.balance - amount
  }
})
```

Declaring the actor `serial` also prevents this overlap. Its code looks the same, because every actor reaches its state through `handle_state`, serial actors included. A serial actor may need less locking for it, or none.

Neither kind of actor makes a whole receive all-or-nothing. Every `await` commits the state changes and outgoing messages made so far, in memory. If the receive fails later, only the work since its last `await` is undone. The language owner decided this on 31 December 2026, and the rule is in [chapter 18 of the specification](https://github.com/atto-lang/atto-spec/blob/main/spec/18-runtime-guarantees.md#commit), with the [reasons and details](https://github.com/atto-lang/atto-spec/blob/main/proposals/await-commit-boundary-v1.md) in a separate note. It has a direct consequence for proofs: the invariant must hold at every `await`, for serial actors too.

A proof for a concurrent actor has to show that its invariant holds whenever other work can run, and that nothing assumed before a suspension is relied on afterwards without a new check. Rely-guarantee reasoning and concurrent separation logic are established methods for this. Isolation keeps the problem inside one actor. It does not remove it.

<figure class="wp-figure">
  <img src="/whitepapers/assets/71-verification-boundary.svg" alt="Left panel, inside one actor: two receives both read a balance of 100, both suspend, and both withdraw 100, so 200 is paid from 100; checking and subtracting in one critical section lets only one succeed. Right panel, between actors: actor A and actor B each have a private heap and a local proof, joined by a typed message contract; a separate system proof covers deadlock, delivery and failure." width="1200" height="600" loading="lazy" decoding="async">
  <figcaption>Figure 3. Inside an actor, a proof must cover overlapping receives. Between actors, local proofs meet at the message contract, and system-wide properties need their own argument. <a href="/whitepapers/assets/71-verification-boundary.svg">Open full-size diagram (SVG)</a></figcaption>
</figure>

### 3.4 Proving each actor does not prove the system

Local proofs combine through contracts. Actor A is proved correct assuming its neighbours respect their message contracts, each neighbour is proved to do so, and a sound composition rule joins the results. If A changes internally and still meets the same contract, A needs a new proof and its neighbours should not.

Some properties do not follow from local proofs, however many there are:

| Property | Follows from local proofs? |
|---|---|
| An actor's own invariant | Yes, under its stated assumptions |
| Both ends of a message agree on its type and contract | Yes, checked for each connection |
| Freedom from deadlock | No. Two correct actors can wait for each other forever |
| Progress and latency | No. They depend on scheduling, fairness and queue limits |
| Correct behaviour under message loss or partition | No. It needs a model of the network and of failure |
| Tenant security | No. Heap isolation is not a sandbox |

### 3.5 Precedent: Rebeca

Using actors as a basis for verification is an established research idea. [Rebeca](https://rebeca-lang.org/), the Reactive Objects Language, is an actor-based modelling language with a formal semantics and model-checking tools. Its objects share no variables and communicate by asynchronous messages. Two results are directly relevant.

- **Compositional verification.** A chosen group of actors is modelled in full, and the rest of the system is replaced by an environment that may send it any message. Sirjani and colleagues prove that safety properties of a certain form (LTL without the "next" operator) that hold for the group also hold for the whole system [1]. Choosing a useful group is left to the modeller.
- **Fewer states to explore.** Timed Rebeca adds computation time, network delay and deadlines [2]. Its floating-time semantics runs each message handler as a single step. Across the authors' examples this removed between 3% and 88% of the states [3].

The second result depends on handlers that run to completion without interruption, in single-threaded actors, with no blocking send or receive. Atto's default actors do not meet those conditions, so the result does not transfer to them. A serial Atto actor is closer, but it can still suspend, so treating its whole receive as one step would need its own proof. Rebeca is also a modelling language, while Atto would have to connect a proof to compiled code.

### 3.6 From source to a proof you can check

The proposed path is to state contracts on the actor, derive the transition system from the compiler's own ownership representation, and discharge the obligations with suitable tools: SMT solvers for arithmetic and state conditions, a model checker for interleavings, and a proof assistant such as Lean for the general theorems.

The contract might look like this. **The `invariant` clause is illustrative. Atto has no such syntax today.**

```atto
define serial actor Account as
  invariant balance >= 0          // illustrative, not implemented

  state {
    let int balance: 0
  }

  receive(ActorMail<Withdraw> message) -> void ::
    val amount = message.value.amount
    self.handle_state(critical-write |s| -> {
      if s.balance >= amount {
        s.balance = s.balance - amount
      }
    })
  end
end
```

The output would be a receipt naming exactly what was proved, under which assumptions, by which checker, and for which executable. The last part matters, because a proof about source code says nothing about a binary until the translation between them is also checked. A deployment policy could then refuse an actor without the receipt it requires.

## 4. One unit from build to deployment

If the actor is the unit of compilation and proof, it can also be the unit of release. The build would produce one signed image per actor type, identified by separate fingerprints so that one change does not invalidate everything:

| Fingerprint | Changes when |
|---|---|
| Interface | Messages, effects, capabilities or public contracts change |
| Implementation | The body, its private helpers or the toolchain change |
| Binary interface | The target, data layout or runtime interface changes |
| Proof | An obligation, assumption, checker or bound fingerprint changes |

A private edit could then be staged, drained and published as a new generation of one actor. A message or state-schema change needs a migration or a coordinated cutover. A change to a shared library or the runtime needs a process release. The specification currently limits hot upgrade to actor implementations, and [Paper 69](69-rapid-actor-deployment.html) covers the mechanism.

## 5. What exists today

Reviewed on 31 December 2026 against the public repositories.

| Part | Status |
|---|---|
| Private heap per actor | **Specified, partly implemented.** Chapter 27's status table, dated 20 November 2026, lists it as working for Java and .NET, limited to a scalar heap for LLVM, and host-only for Wasm |
| `receive` takes one `ActorMail<T>` | **Specified** in chapter 5. Support differs between compilers |
| Concurrent by default, `serial` opt-in | **Specified** in chapter 5. Support differs between compilers |
| Every `await` commits | **Specified** in chapter 18 and only partly implemented. In a small test reported with the rule, Cranelift and .NET commit when the receive really pauses, but not always when the awaited work has already finished. LLVM and Java were not run |
| Incremental compilation | **Partial, and not per actor.** The [Rust compiler](https://github.com/atto-lang/atto-source.rs/blob/main/docs/incremental-compilation-v1.md) has an in-memory cache for whole builds, plus a tested planner that works out which namespaces to recheck. The [Java compiler](https://github.com/atto-lang/atto-source.java/blob/main/docs/INCREMENTAL_COMPILATION_V1.md) caches by file |
| Actor-level reuse | **Proposed** in a [draft](https://github.com/atto-lang/atto-spec/blob/main/proposals/actor-ownership-and-supervisor-upgrades-v1.md) that reports no measured speedup |
| Actor semantics for verification | **Proposed** in a [draft](https://github.com/atto-lang/atto-spec/blob/main/docs/proposals/actor-centric-formal-verification.md) that is not yet normative |
| Actor invariants, message protocols, proof receipts | **Proposed.** The Java parser accepts `requires` and `ensures` on a narrow form of checked integer function, not on actors |
| Machine-checked proofs | **Early**, about a hand-written model of actors, described below |

The most complete proofs are in the [specification repository](https://github.com/atto-lang/atto-spec/tree/main/formal/verification/lean/actors). They are written in Lean 4 about a small, hand-written model of Atto actors, and they cover every schedule the model allows. They were merged on 31 December 2026 and have had no independent review. It proves that, in the model:

- One actor cannot change or observe another's memory, provided every access is checked.
- An object moved through a message has one holder at all times, even if the sender fails.
- A suspended receive can be woken at most once with the same ticket.
- A failed turn leaves state and mail as they were at the last commit.
- Messages from one sender to one mailbox arrive in the order the sender's turns commit.
- An actor invariant can be established by one of two rules, one for ordinary actors and one for serial actors. Both require it to hold at every `await`.
- Two steps that pass an independence check reach the same state in either order.

It also proves, for a small order workflow, that an order cannot ship unpaid, whatever messages arrived before. Thirteen deliberate changes to the model's rules each make a proof fail, which shows that the results depend on those rules.

Separately, an earlier [Rust prototype](https://github.com/atto-lang/atto-platform-conformance/tree/75e333000e3e0543483ee4275c00ac1696d11cb1/docs/proposals/actor-state-machine) explores every interleaving of two receives competing for one unit. It finds the stale-read bug from section 3.3 and finds no violation in the corrected version.

None of this verifies an Atto program, compiler or runtime. Nobody has shown that a compiler or runtime matches the model. Progress and freedom from deadlock are not proved, and the model leaves out timers, child tasks, borrows, frozen sharing and segments of one actor running in parallel.

## 6. How the claims could fail

Each claim should be tested in a way that can refute it.

| Claim | Refuted if |
|---|---|
| A private edit rechecks one actor | An unrelated actor is recompiled or re-proved with no recorded dependency |
| Incremental builds are correct | Any diagnostic or behaviour differs from a clean build |
| Actor boundaries make builds faster | Edit-to-build time on a large program is no better than with namespace-level reuse |
| Proof reuse is sound | An old proof is accepted after the code, contract, assumption or checker changed |
| Local proofs compose | A system of proved actors breaks a property the composition rule said it had |

The tests need deliberate faults, such as a removed dependency edge, a stale proof or an unguarded interleaving. A checker that has never rejected anything has not shown much.

The sensible next step is narrow: one compiler, one serial actor and one concurrent actor, with an invariant proved for the code that compiler actually produces, a planted bug caught in each, and a measured private edit.

## 7. Related work

Most of the ingredients have precedents. The proposal here is to use one boundary for all of them.

- **Erlang/OTP** gives each process its own heap and supports code replacement in running systems, one module at a time [4, 5].
- **Pony** checks statically that actors do not share mutable state unsafely, using reference capabilities [6].
- **Rust** checks ownership at compile time and reuses compiler queries between builds [7].
- **Unison** identifies definitions by a hash of their content, which avoids rebuilding unchanged code [8].
- **Par** describes conversations between processes with session types [9]. [Paper 70](70-par-inspired-actor-protocols.html) considers what Atto can learn from it.
- **Rebeca** uses actors as the basis for model checking and compositional verification [1–3].

See also [Paper 31 on ownership verification](31-ownership-verification.html), [Paper 33 on deadlock](33-deadlock-concurrency.html), [Paper 35 on translation validation](35-translation-validation.html) and [Paper 48 on incremental compilation](48-incremental-compilation.html).

## References

1. M. Sirjani, A. Movaghar, A. Shali and F. S. de Boer, "Model Checking, Automated Abstraction, and Compositional Verification of Rebeca Models", *Journal of Universal Computer Science* 11(6), 2005, pp. 1054–1082. [PDF](https://www.jucs.org/jucs_11_6/model_checking_automated_abstraction/Sirjani_M.pdf).
2. M. Sirjani and E. Khamespanah, "Timed Actors and Their Formal Verification", 2023. [arXiv:2309.07302](https://arxiv.org/abs/2309.07302).
3. E. Khamespanah, M. Sirjani, M. Viswanathan and R. Khosravi, "Floating Time Transition System: More Efficient Analysis of Timed Actors", 2015. [PDF](https://rebeca-lang.org/assets/papers/2015/FTTStoTTS.pdf). The range is taken from the state-count reductions in Table 1.
4. J. Armstrong, *Making reliable distributed systems in the presence of software errors*, PhD thesis, KTH, 2003. [PDF](https://erlang.org/download/armstrong_thesis_2003.pdf).
5. Erlang/OTP documentation, [Code Loading](https://www.erlang.org/doc/system/code_loading.html) and [Garbage Collection](https://www.erlang.org/doc/apps/erts/GarbageCollection.html).
6. S. Clebsch, S. Drossopoulou, S. Blessing and A. McNeil, "Deny capabilities for safe, fast actors", AGERE 2015. [DOI](https://doi.org/10.1145/2824815.2824816).
7. Rust compiler development guide, [Incremental compilation](https://rustc-dev-guide.rust-lang.org/queries/incremental-compilation.html).
8. Unison, [The Big Idea](https://www.unison-lang.org/docs/the-big-idea/).
9. Par, [project home](https://www.par.run/).
