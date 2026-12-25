---
layout: whitepaper
title: "What AttoLang Can Learn from Par: Linear Sessions and Protocol-Typed Actors"
permalink: /whitepapers/70-par-inspired-actor-protocols.html
description: "A proposal for dual session endpoints, protocol-typed actors, ownership-aware communication, scoped progress and portable verification inspired by Par."
---

# What AttoLang Can Learn from Par: Linear Sessions and Protocol-Typed Actors

**Technical Papers · Paper 70 · Version 0.4 · 12 December 2026**  
**Status:** Research and design proposal. The syntax, semantics, implementation stages and proof obligations below are proposed, not verified compiler features. No performance or backend-conformance results are claimed.

## Abstract

An actor interface usually specifies what messages may be sent, but not which message is legal next. A file service may accept Open, Read and Close, yet the type of its reference alone does not prevent reading before opening or closing twice. These errors are temporal rather than merely structural. The experimental language Par demonstrates an alternative: communication itself participates in the type system, with linear resources, dual endpoints and structured progress.

AttoLang can borrow these ideas without becoming a process calculus or abandoning its actor-first design. We propose an opt-in session layer over existing actors and channels, with protocol declarations, state-indexed owned endpoints, explicit failure transitions, bounded mailboxes and portable compiler checks. A second, more restrictive profile would investigate progress guarantees under a disciplined communication topology. General actors, supervision, explicit effects, remote failures and native AOT remain part of Atto's model.

## 1. What Par contributes

Par is an experimental concurrent language grounded in classical linear logic. Its maintainers describe a correspondence between programs and proofs, with session types and duality at the center of the language [1–3]. Its process notation exposes communication while its expression notation offers familiar programming constructs. The project describes dependency-driven concurrency, a tree-like communication discipline and a distinction between recursive and iterative types. It checks well-founded recursion by default, with an explicit escape hatch.

The underlying theoretical inspiration is Philip Wadler's Classical Processes (CP), which connects classical linear logic propositions to session types [4]. Par's design is particularly interesting because the theory is not confined to a library API: the type checker can reason about obligations across the whole expression.

| Par idea | Atto research direction | Deliberate difference |
|---|---|---|
| Linear values | Owned, state-indexed session endpoints | Ordinary Atto values need not all be linear |
| Duality | Generate the opposite role from one protocol | Existing actor references remain reusable |
| Typed communication | Check order, branch and payload | Support mailbox admission and failure explicitly |
| Dependency-driven concurrency | Schedule independent pure or effect-disjoint tasks | Do not silently reorder observable effects |
| Progress discipline | Restricted, analyzable session profile | No universal deadlock-freedom claim |
| Checked recursion | Optional decreasing measures or productive loops | General systems loops remain available |

Par's documented goals apply to its own semantics and restrictions, not automatically to an actor runtime, a distributed transport or a foreign function. The question is which guarantees survive an explicit refinement into Atto's runtime.

<figure class="wp-figure">
  <img src="/whitepapers/assets/70-par-inspired-actor-protocols.svg" alt="A client sends OpenFile, receives OpenResult, enters the ready state on success or ends on failure, then may read chunks repeatedly and close with an acknowledgement. The server has the opposite send and receive actions." width="1000" height="520" loading="lazy" decoding="async">
  <figcaption>Figure 1. A richer future session graph with separate send, receive and result-dependent states. The unary source pilot in Section 2 compresses successful request/reply pairs into one declared transition; the figure is conceptual, not a guarantee of delivery. <a href="/whitepapers/assets/70-par-inspired-actor-protocols.svg">Open full-size diagram (SVG)</a></figcaption>
</figure>

## 2. Protocol declarations that fit Atto

A protocol declaration describes a role from its own perspective. The canonical target spelling below follows the owner-selected direction in [atto-spec #665](https://github.com/atto-lang/atto-spec/pull/665): reserve `define` for file-level declarations such as `define protocol`. Within that declaration, use `state Name as ... end` without a nested `define`. The grammar and compiler qualification remain pending.

```atto
define protocol FileSession
    sends OpenFile, ReadFile, CloseFile
    receives OpenResult, ReadResult, CloseResult
as
    initial Unopened

    state Unopened as
        on OpenFile -> Opened replies OpenResult
    end

    state Opened as
        on ReadFile -> Opened replies ReadResult
        on CloseFile -> Closed replies CloseResult
    end

    state Closed as
        terminal
    end
end
```

The header is an inventory, not an ordering constraint. The local states and their transitions establish the order. The terminal marker must be the sole item in its state body; the earlier shorthand `terminal state Closed` can normalize to the same graph. The self-loop permits repeated reads without implying progress or termination. The unary pilot advances only after a successful correlated commit and reply. Distinct result-dependent successor branches (such as Figure 1's success/error branches) remain a richer session-graph research extension, not pilot source syntax.

The server's complementary role is generated from the same canonical graph rather than written a second time. A client send is a server receive; a client receive is a server send. A branch chosen by one role is observed by the other. Both roles agree on payload types, labels and termination. This duality is about the communication contract, not the server's internal implementation.

An actor may expose many sessions concurrently. Its ordinary address is a reusable service capability; each accepted session yields distinct owned endpoints. A file actor can still manage many files or clients, subject to its state isolation policy. The endpoint belongs to one conversation and cannot be cloned like an actor address.

## 3. The ownership discipline

An endpoint's type denotes the next permitted action. In mathematical notation, E(P, r, q) is an endpoint for protocol P, role r and state q. A transition consumes that endpoint and returns the next one; a failed admission must not silently consume the right to retry.

```text
send:    E(P, client, Opening) x OpenFile
         -> Accepted(Pending(P, client, AwaitOpen))
          | Rejected(E(P, client, Opening), OpenFile, AdmissionError)
          | Terminated(SessionFailure)

receive: Pending(P, client, AwaitOpen)
         -> Opened(E(P, client, Ready), FileInfo)
          | Refused(OpenError)
          | Terminated(SessionFailure)
```

These signatures are semantic pseudocode rather than library API commitments. Admission is a local ownership transfer, not proof that the server has performed an operation. On accepted send the runtime owns the message; on rejection it returns the original owned message if still recoverable. A failure with uncertain remote outcome must be represented separately from a confirmed rejection, and must never manufacture a second copy of a transferred resource.

A possible explicit source-level flow using the existing affine typestate proposal is:

```atto
// Illustrative static source, not a verified guest fixture.
val unopened = await spawn FileServer()
val opening = unopened.call(OpenFile(path))
val (result, opened) = await opening?
val reading = opened.call(ReadFile())
val (data, still_opened) = await reading?
val closing = still_opened.call(CloseFile())
val (closed_result, closed) = await closing?
closed.complete_protocol()
```

This assumes an actor implementation that establishes the declared sealed-state correspondence. The pending call is not a usable successor endpoint: admission alone cannot establish that the file opened.

The example abbreviates admission handling: the proposed question-mark operator must not erase a returned live endpoint or payload. Its use is legal only if the enclosing return type carries the complete rejection obligation, or an explicit cleanup transition discharges it. Otherwise the compiler must reject the code. The precise integration with Atto's ownership syntax requires a language-specification decision.

The important distinction is that memory ownership and communication ownership reinforce each other. A buffer moved in a message cannot be accessed by the sender after admission; similarly a consumed endpoint cannot be used to send an action belonging to an earlier state.

### Static rejection examples

| Misuse | Expected diagnostic category |
|---|---|
| ReadFile while Unopened | Illegal protocol action |
| CloseFile twice through an old endpoint | Use after move |
| Copy a live endpoint | Noncopyable session resource |
| Forget an endpoint in a return branch | Outstanding session obligation |
| Join branches containing different states without a tagged union | Incompatible control-flow join |
| Receive an undeclared reply | Invalid protocol transition |
| Borrow an endpoint across a suspension that permits conflicting access | Invalid borrow across suspension |
| Discard a rejected owned message through error propagation | Outstanding ownership obligation |

Diagnostics should identify the protocol, current state, attempted action, source span and legal next actions. Do not rely on compiler-specific wording for portable tests.

## 4. A small formal core

A first implementation can use binary, finite-state protocols with recursion represented by explicit graph edges. Every state has either a set of outbound choices, a set of inbound choices, or a terminal marker. Mixed send/receive choice is excluded initially because it introduces additional ambiguity about which role selects the next transition.

Define the local grammar:

```text
S ::= end
    | !{ label_i(T_i).S_i }      outbound choice
    | ?{ label_i(T_i).S_i }      inbound choice
    | mu X.S | X                guarded recursion

dual(end) = end
dual(!{l_i(T_i).S_i}) = ?{l_i(T_i).dual(S_i)}
dual(?{l_i(T_i).S_i}) = !{l_i(T_i).dual(S_i)}
dual(mu X.S) = mu X.dual(S)
dual(X) = X
```

Use canonical graph nodes for recursive states so equality and duality terminate on finite representations. Labels must be unique within each choice; payload types must satisfy the applicable ownership and transport rules. The compiler rejects unguarded recursion and unreachable states. Double duality holds up to graph equivalence by structural induction on finite syntax (or coinduction on its guarded unfolding).

A typing judgment Γ; Δ ⊢ e : T ▷ Δ' separates ordinary reusable bindings Γ from linear obligations Δ. An action consumes one entry E(P,r,q) and introduces its successor only on the corresponding result branch. A terminal state can be discharged. Control-flow joins require matching obligations or an explicit sum that records the alternatives.

The runtime configuration contains endpoints, two directional FIFO queues and actor/task state. With asynchronous send, endpoint states need not be immediate duals at every instant: a sender may have advanced while its message remains in flight. The invariant instead relates the endpoint histories through the queued messages. A matching receive consumes the head of its queue, and replaying the in-flight actions from the lagging side reconciles the two histories. Failure and cancellation add separate transition rules, not arbitrary edits to those histories.

### Proof obligations

1. **Preservation:** a permitted reduction preserves endpoint uniqueness, queue typing and consistent protocol history.
2. **Communication safety:** a successful receive matches the permitted label and payload at the receiving state.
3. **Linearity:** no successful execution step duplicates the right to advance a session.
4. **Resource accounting:** each accepted, rejected or terminal transition accounts for every moved payload exactly once.
5. **Termination of checking:** well-formed finite graphs, dual generation and state equivalence checking terminate.
6. **Scoped progress:** under explicit topology, scheduling, buffering and failure assumptions, a nonterminal closed configuration can reduce or legitimately wait for its environment.

These are theorem statements to establish, not proofs already supplied by Par or by Atto. The last property must be separated from starvation freedom and time-bounded response.

## 5. Runtime semantics: admission, backpressure and failure

Actor mailboxes can be bounded. A send that returns before processing has only achieved admission; a successful protocol reply indicates whatever processing contract the protocol actually promises. An asynchronous transport adds another boundary between sender-side admission and receiver-side admission.

For the first local profile, use dedicated logical FIFO streams per session direction, even if the implementation multiplexes many streams into one actor mailbox. Define a linearization point for admission: before it, rejection retains ownership; after it, the runtime owns the message and a cancellation must settle the resulting obligation. Queue reservation and state advancement must agree at that point. A full queue may suspend or return a typed backpressure result; it may not advance the protocol and discard the message.

| Event | Required semantic treatment |
|---|---|
| Mailbox full | Retryable rejection or suspension with the endpoint reserved |
| Close races with send | Exactly one admission/closure outcome |
| Actor stops before accepting | Confirmed rejection or terminal notification |
| Actor stops after acceptance | Session failure; processing outcome may be unknown |
| Deadline expires | Cancel or return a still-owned pending obligation, depending on policy |
| Peer restarts | Old-generation endpoints terminate unless explicit resume is specified |
| Duplicate transport delivery | Reject or deduplicate before applying the transition |

Supervision remains orthogonal. An actor panic is reported through its supervisor mechanism; it should also settle affected sessions with a typed terminal failure, without granting the actor a way to intercept its own panic. A protocol must not promise that cleanup runs after a process crash. Durable resources need separate persistence and recovery contracts.

For remote sessions, the transport adapter must define ordering, message identifiers, generation and sequence validation, limits, reconnection and uncertainty. A timeout does not prove that the remote operation was not committed. Exactly-once external side effects require application-level idempotency or transactional coordination beyond a session type. Do not advertise delivery, crash freedom or authentication from a type signature alone.

## 6. Progress is not a universal actor guarantee

Consider two actors A and B, each waiting for the other's reply while holding the only execution opportunity needed to generate its own reply. Both may obey individually valid binary protocols and still form a global wait cycle. Similarly, bounded queues can deadlock even if an unbounded asynchronous calculus admits progress.

Par's stronger claims depend on its own communication discipline. Atto should therefore separate two opt-in profiles:

- **Session-safe:** local transition order, payload typing, ownership and terminal obligations are checked. Dynamic actor topology and external I/O are allowed. Deadlocks, starvation and environmental nonresponse are not ruled out.
- **Progress-checked:** a restricted closed subsystem uses analyzable session creation, explicit dependency ordering, scoped endpoint lifetimes and a prescribed buffering model. Arbitrary callbacks, hidden waits, unrestricted delegation and foreign blocking effects are excluded until modeled.

<figure class="wp-figure">
  <img src="/whitepapers/assets/70-par-progress-boundary.svg" alt="Left: two ordinary actors wait on one another in a cycle despite having valid individual sessions. Right: a restricted scope has a coordinator and two independent leaf tasks, with no cyclic wait dependencies. External failures remain outside the proof boundary." width="1000" height="430" loading="lazy" decoding="async">
  <figcaption>Figure 2. Protocol conformance does not imply global progress. A restricted dependency topology is a possible basis for a stronger theorem, not sufficient without the scheduling and queue assumptions. <a href="/whitepapers/assets/70-par-progress-boundary.svg">Open full-size diagram (SVG)</a></figcaption>
</figure>

A conservative starting rule is to assign each potentially blocking dependency a rank and require every wait edge to point to a strictly smaller rank. This prohibits cycles in that modeled graph: following a cycle would produce a strict decrease back to its original rank, a contradiction. The argument is only about that graph. It does not establish that a leaf makes progress, that a scheduler is fair, or that a bounded send is safe. Every implicit wait, including backpressure and cleanup, must participate in the analysis or be excluded.

Long-lived services need productivity rather than global termination. A separate annotation could require a recursive computation to decrease a well-founded measure, or an iterative session to perform an observable communication before repeating. These properties should not be imposed on ordinary Atto loops without a separate design decision.

## 7. Dependency-driven concurrency without hidden effects

Par motivates a useful compiler optimization: independent computations can be scheduled concurrently. Atto should start with opt-in structured tasks whose effects and ownership are known.

```text
                     immutable request
                         /       \
                 parse metadata   compute checksum
                         \       /
                      combine result
```

The two operations can execute concurrently if neither observes or mutates the other's state, they do not compete for a linear resource, and their failure and cancellation semantics are preserved. The result join waits for both. An optimizer must not infer independence merely because two source expressions name different variables: aliasing, shared effects, actor turn ordering, resource limits and exceptions can make reordering observable.

A simple dependency graph should record data flow, exclusive ownership, effect ordering and structured lifetime edges. Its runtime realization may choose sequential execution for small work. No claim about faster execution follows from independence alone. Explicit suspension and scheduling controls remain available for systems programmers.

## 8. From source to portable AOT

The proposed implementation uses a shared semantic contract rather than copying Par's execution engine.

| Stage | Required work |
|---|---|
| Parser and formatter | Parse the agreed protocol declaration; preserve role and direction, normalize source safely |
| Name resolution | Resolve payloads and protocol names; prohibit ambiguous or duplicate labels |
| Protocol elaboration | Generate canonical finite graph, dual role and deterministic state identifiers |
| Ownership/effect checker | Track endpoint state and payload consumption through branches, loops, suspension and cleanup |
| HIR | Represent typed transitions and their admission/failure result alternatives |
| MIR | Retain explicit transition, transfer and cancellation operations with source locations |
| Runtime adapter | Implement session identity, ordering, admission, wakeup and closure |
| Code generation | Lower checked operations without changing result, ownership or effect ordering |
| Conformance harness | Compare observable guest traces and terminal resource accounting across targets |

A useful canonical contract is a versioned graph with stable protocol ID, role, message label, payload schema, state IDs and transition targets. A local optimized endpoint might be represented by a compact handle and static state information; dynamic transport requires additional runtime validation. The compiler may erase redundant checks only when the trust boundary and proof justify doing so. A remote peer is not trusted merely because a local caller type-checks.

### Backend qualification plan

Every backend that opts in must consume the same fixture semantics and produce independently observed guest behavior. A compiler that rejects an unsupported feature clearly is preferable to one that silently lowers it to an unchecked mailbox operation.

| Backend family | Candidate adapter | Evidence required |
|---|---|---|
| Java/JVM and native AOT | Actor task and mailbox adapter | Compile, guest execute, negative diagnostic and native-AOT traces |
| LLVM/native | Owned handles and explicit queue operations | Guest traces, memory accounting and sanitizer runs |
| WASM/browser | Worker or local queue adapter | Guest execution with typed worker-boundary failure |
| .NET AOT | Explicit continuation and actor adapter | Native AOT execution, not JIT-only evidence |
| Forge | Engine-specific task and mailbox adapter | Guest traces in each claimed execution tier |
| Other Atto compiler targets | Explicit capability declaration | Same fixtures where supported; otherwise Unsupported |

This table is a proposed qualification matrix, not an assertion of backend implementation. Backend-specific representations may differ; observable ownership and protocol behavior must agree.

## 9. Formal methods and acceptance tests

The first formal artifact should be an executable reference transition model independent of backend internals. Explore bounded configurations with two directions, at least two sessions, capacity one and two, and nondeterministic scheduling, send, receive, cancellation and closure. Include duplicate and stale messages for the transport profile. A bounded model check can expose counterexamples but cannot by itself prove an unbounded theorem.

A proof assistant development can then formalize duality, preservation and communication safety for a small core; add bounded admission and cancellation in separate refinement steps. Every new transition must preserve resource accounting. A distinct progress theorem requires the topology and fairness assumptions stated in Section 6.

| Fixture ID | Expected observation |
|---|---|
| SESSION-001 | Complete Open, Read, Close trace reaches both terminal states |
| SESSION-002 | Read before Open rejected at compile time |
| SESSION-003 | Reusing consumed endpoint rejected |
| SESSION-004 | Dual roles agree on all tagged outcomes |
| SESSION-005 | Non-exhaustive receive rejected |
| SESSION-006 | Full queue returns original endpoint and owned payload |
| SESSION-007 | Cancel/admission race settles exactly one ownership outcome |
| SESSION-008 | EOF branch may still close |
| SESSION-009 | Incompatible state join rejected |
| SESSION-010 | Actor failure terminates pending session with explicit uncertainty |
| SESSION-011 | Stale-generation reply does not advance a new session |
| SESSION-012 | Independent sessions do not consume one another's messages |
| SESSION-013 | Progress profile rejects a cyclic wait graph |
| SESSION-014 | General session-safe profile does not claim deadlock freedom |
| SESSION-015 | Protocol descriptor mismatch rejects binding before use |
| SESSION-016 | Recursive state graph canonicalizes deterministically |

Record source revision, compiler artifact digest, target profile, guest exit result, trace and test receipt. Compare normalized semantic events rather than incidental addresses, carrier IDs or scheduler ordering between independent sessions. Negative fixtures must demonstrate the intended diagnostic; an unrelated parse failure is not sufficient. A zero-step workflow or a host-only unit test is not guest conformance.

Mutation tests should intentionally remove the endpoint-state check, duplicate a move, drop a rejection payload and permit stale replies. Each mutation should be detected by at least one fixture.

## 10. Protocol evolution and durable actors

Hot-swapping an actor while it owns active sessions changes more than its code. A protocol graph is part of its compatibility contract. A new actor implementation must preserve the previously promised trace language for old endpoints, or retain the old implementation until those endpoints reach terminal states. Payload compatibility alone is not sufficient.

For v1, require exact descriptor compatibility at the binding boundary. Later work may introduce explicitly proved directional subtyping for permitted extension of choices, with special attention to asynchronous buffering and delegation. Multiparty asynchronous session types provide relevant prior art for reasoning about multiple roles [5], but are not a shortcut around Atto's distributed failure semantics.

A durable session additionally requires a recovery policy for its pending messages, actor generation, deduplication state and externally committed effects. A checkpoint can record protocol state only if its relationship to the admitted message log is atomic or otherwise recoverable. Reconnect must never resurrect a consumed endpoint implicitly.

The related Atto papers on [durable actors](08-durable-actors-and-hot-upgrades.md), [deadlock and concurrency safety](33-deadlock-concurrency.md), [backpressure](41-backpressure.md) and [rapid actor deployment](69-rapid-actor-deployment.md) discuss complementary design constraints.

## 11. Evaluation and adoption sequence

The key evaluation question is whether protocol typing rejects useful classes of temporal bugs without imposing unreasonable programming or runtime costs. Compare the same workloads in an ordinary typed-mailbox implementation and a protocol-typed implementation: a local file session, a bounded producer/consumer stream, and a supervised request/reply service.

Measure compile time, code size, allocations per session, throughput, p50/p99 latency under fixed load, cancellation latency and diagnostic quality. Include rejected workloads and peak queue occupancy. Report raw samples, hardware, backend, compiler revision, queue policy, workload and repeated trials. Do not publish a performance advantage without measured evidence.

| Phase | Deliverable | Exit criterion |
|---|---|---|
| P0 | Language-spec RFC and syntax examples | Agreed semantics, ownership and failure contracts |
| P1 | Canonical graph and reference checker | Positive/negative fixtures, duality checks |
| P2 | Local session-safe actor execution | Real guest traces, failure and admission tests |
| P3 | Formal core and bounded race exploration | Reproducible proofs/model-check receipts with scope |
| P4 | Portable backend rollout | Each backend independently qualifies the shared suite |
| P5 | Restricted progress profile | Explicit assumptions and independently checked theorem |
| P6 | Remote transport, versioning and durable sessions | Failure injection, compatibility and recovery evidence |

P0 should settle syntax before parser work spreads across independent compilers. P2 need not wait for global progress proofs. P5 must not weaken general actors or be marketed as universal deadlock freedom. P6 should begin with exact compatibility and typed transport failure; more permissive protocol evolution follows separate verification.

## Additional proof obligation: protocol advancement under failed admission

A session-type checker can establish that the next message is permitted by a protocol state, but a bounded runtime queue can reject that message. The design needs an explicit relationship between static endpoint consumption and the admission transition. A failed admission must not advance the peer's protocol state as if delivery occurred.

Consider a language-neutral client endpoint at state Ready with one permitted Read request. A candidate operation consumes the endpoint and returns either an accepted pending-state endpoint or a rejected result carrying whatever authority the specified failure contract preserves. A retry is legal only when that authority and operation identity remain valid. If the request was admitted but completion is ambiguous, the endpoint must represent a pending or reconciliation obligation rather than silently return to Ready. This sketch is not a proposed final syntax.

Model the pair of dual endpoints, one bounded transport slot and an operation identity. Explore admission failure, successful enqueue, peer cancellation, duplicate reply and close while pending. Assert that no successful transition consumes the same linear endpoint twice, message and endpoint dispositions agree, and a rejected send does not create an unmatched receive obligation. A mutation advancing the sender on rejection should violate the relation. Separately investigate progress under named fairness and topology restrictions; a correctly typed session can still face transport loss or resource exhaustion outside those assumptions.

For durable sessions, persist protocol position and operation outcome together where required by the authority contract. A hot upgrade that changes the next legal message needs a versioned compatibility relation, not only a compatible payload type. See [Paper 18](18-distributed-state.html), [Paper 33](33-deadlock-concurrency.html) and [Paper 43](43-rolling-upgrades.html). No solver execution or implemented session guarantee is claimed by this extension.

## 12. Conclusion

Par offers Atto a compelling distinction: a message's type describes its contents, while a session type describes the legal conversation. Combining a state-indexed endpoint with Atto's ownership rules could eliminate wrong-order messages, endpoint duplication and incomplete session handling at compile time.

Atto should retain its general actor model and adopt the strongest ideas in layers: linear sessions first, scoped progress second, and carefully verified distributed and durable extensions later. The goal is a practical actor systems language whose communication guarantees are explicit, mechanically testable and portable across execution backends.

## References

1. Par team, [Par language homepage](https://www.par.run/), project description, accessed 11 December 2026.
2. Par team, [par-lang source repository](https://github.com/par-team/par-lang), project design and scope, accessed 11 December 2026.
3. Par team, [The Process Syntax](https://par.run/book/process_syntax), [Types & Their Expressions](https://par.run/book/types_and_expressions), and [Nondeterminism, Servers & Clients](https://par.run/book/nondeterminism/), online book, accessed 11 December 2026.
4. Philip Wadler, [Propositions as Sessions](https://www.cambridge.org/core/journals/journal-of-functional-programming/article/propositions-as-sessions/0985539E5D607AC00FB00FF900BA1C86), Journal of Functional Programming 24(2–3), 2014; earlier ICFP 2012 version.
5. Kohei Honda, Nobuko Yoshida and Marco Carbone, [Multiparty Asynchronous Session Types](https://spiral.imperial.ac.uk/entities/publication/c8344d76-8721-46da-8248-cff7a67de886), research on global types and asynchronous multiparty communication.

## Evidence and limitations

This article is an original Atto design proposal informed by the cited work. It is not affiliated with or endorsed by Par's authors. No compiler implementation, executable model-check result, machine-checked proof, benchmark, backend parity or live deployment is asserted. All Atto protocol code is illustrative pending a normative specification.
