# Par-inspired verified actor sessions (research RFC)

Status: DRAFT / NOT_EXECUTED. Extends, does not replace, [actor protocol typestate](../language/actor-protocol-typestate-v1.md), spec #203 and tracking issues #271 and #541. Inspiration: [Par](https://par.run/), [Propositions as Sessions](https://homepages.inf.ed.ac.uk/wadler/papers/propositions-as-sessions/propositions-as-sessions.pdf), and [Mailbox Types for Unordered Interactions](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ECOOP.2018.15). No imported implementation.

## Owner-directed surface
Use the declaration header before `as`, not a competing process calculus:
```atto
define protocol FileSession
    sends OpenFile
    receives OpenResult
as
    initial Unopened
    state Unopened as
        on OpenFile -> Opened replies OpenResult
    end
    terminal state Opened
end
```
Header spelling is owner-directed; body above is an illustrative minimal one-step client contract, pending reconciliation with existing actor-centric on/replies rules. For this RFC the header is from the declared endpoint's perspective: outgoing request, incoming reply. Existing actor `implements` sees the checked complementary direction. Do not reverse existing actor-centric declarations by inference. Resolve role/perspective explicitly at binding; headerless existing syntax retains existing meaning. Additional header entries, branching, stream cardinality, recursive sessions and role binding spelling remain review decisions. Header describes the permitted nominal message inventory, not chronological order; the body defines transitions. Header/body mismatch and ambiguous direction are errors. For a real file workflow add Read/Close messages and a Closed terminal, rather than interpreting Opened as a closed file.


## Owner-directed protocol-local state syntax

Use `state Name as ... end` for protocol-local states. Reserve `define` for file-level declarations such as `define protocol`, not nested state members. The owner-selected syntax below is the canonical target for this RFC; implementation qualification remains pending.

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

- Each state is a nominal protocol-local proof index, not an actor, class, mutable field or global enum. Resolve state names in the owning protocol, permit forward references in the same graph and reject duplicate or foreign targets. A state name alone cannot mint a handle. State identity is independent of spelling in unrelated protocols.
- One explicit initial state; one or more explicitly terminal states. A terminal state has no outgoing transition; an empty nonterminal state is not automatically terminal. Each source-state/message pair has at most one deterministic transition in this pilot. Repeated ReadFile is a finite graph self-loop, not an unbounded progress proof; no recursive protocol type definitions are required.
- The header describes client-perspective message inventory, and the state body describes which requests and corresponding replies are permitted at that point. Retain stream cardinality and commit/reply/EOF authority rules. An actor implementing the complementary role retains its existing sealed state and handler APIs.
- Normalize the canonical `state X as ... end` with sole `terminal` marker and the legacy shorthand `terminal state X` to the same checked graph. Reject the superseded nested `define state` spelling in the pilot. Do not silently change direction or introduce global state declarations. Explicit standalone/reusable state fragments, state inheritance, guards and entry/exit side effects are separate research questions; v1 state declarations contain only protocol metadata, not executable handlers.
- Additional acceptance: S01 nested declaration parse/format round trip and canonical graph equivalence; S02 identical state names in distinct protocols; S03 forward target succeeds, unresolved and foreign target rejected; S04 duplicate state/transition and terminal with outgoing edge rejected; S05 missing initial, missing terminal and empty nonterminal rejected; S06 open/read/read/close trace accepted and read-before-open/read-after-close rejected; S07 header inventory and dual role checked; S08 self-loop remains safe without claiming termination; S09 reject nested `define state` while preserving top-level `define protocol`. Retain fail-closed guest emission until actual runtime refinement evidence exists.

## Semantics and parameters
- Keep ordinary actors, `ActorRef`, typed sends/receives and sealed state. Session endpoints refine affine ProtocolHandle, with a distinct optional strict completion obligation (resolve, cancel or transfer on all exits); no copy/share/forged cast or raw ref authority.
- Derive binary duality from a normalized protocol graph (send/receive, select/offer, end); require involution and matched nominal payload/cardinality. Do not conflate mailbox admission with protocol commit. Successor is minted only once after correlated commit/reply or drained normal EOF; failure/cancel/restart never recreates old authority. Exactly-once local completion is not exactly-once distributed delivery.
- CFG tracks possible state set and linear obligation; joins require all alternatives safe, `select` consumes only chosen authority and retains/cancels other obligations. Preserve throw/raise/panic, priority CONTROL, generation fencing and separate sealed state correspondence. Scope failure must resolve pending completion even if actor cannot catch panic.
- Pilot parameters: binary, finite graph (self-loops allowed; no recursive type declarations), at most one in-flight transition per endpoint, explicit queue capacity and checked resource budgets; no global fairness assumption. Unbounded progress or multiparty deadlock freedom is not implied. Later guarded recursion, session delegation and mailbox-type analysis require separate proofs; dynamic actor topologies get conservative unknown results.

## Acceptance targets
P01 parse/format header round trip and legacy headerless positive; P02 wrong-direction and undeclared nominal message diagnostic; P03 mismatched dual/cardinality; P04 successful one-step transition returns exactly one successor; P05 before-open/read-after-close rejection in extended fixture; P06 double use, share and escaping loan rejected; P07 branch join of incompatible states; P08 select cancellation preserves loser endpoint; P09 admission without commit cannot mint successor; P10 stale generation after restart; P11 stream EOF versus failure; P12 unresolved completion on normal exit; P13 panic supervisor CONTROL plus terminal abort; P14 bounded wait cycle reported without universal deadlock claim. Negative semantic fixtures must parse paired positives and emit no guest artifact.

## Engineering sequence

The [verified actor session rollout](../proposals/verified-actor-session-rollout-v1.md) stages compiler, guest, and gradual proof work against this RFC.
Reconcile #541 and #271; choose header perspective/role syntax before ratification. Extend existing protocol model and typed HIR/MIR instead of separate protocol compiler; formatter round-trip; shared oracle; Java/Rust/LLVM first guest slice; then remaining applicable profiles with differential trace equivalence. Model-check duality, linear conservation and terminal uniqueness; state bounds and fairness. All profiles NOT_EXECUTED. No compiler implementation or proof asserted.

## P1: executable directional descriptor reference (candidate)

The new reference elaborator reuses the existing typestate validator. It checks explicit role and exact sends/receives inventories, nominal unary reply consistency, and generates immutable, deterministic request/pending/reply graphs with a complementary role. Finite graph loops (including repeated ReadFile) are accepted; recursive type definitions and stream/duplex extensions are not covered by this narrow oracle. Existing headerless and stream contracts are unchanged. Pending nodes describe successful communication traces, not runtime authority: only the existing correlated commit/reply rule may mint a successor. Resolved nominal identities and syntax-to-graph lowering remain compiler work.

Double duality follows from reversing each direction and exchanging role and inventories twice. This is a structural argument, not a mechanized theorem; no progress proof follows. Authoring JS isolate ran the normalized-graph core: 1698 assertions over 80 bounded reachable forward graphs with optional self-loops and negative controls. Hosted Node integration with the actual validator, parser/formatter and all guest execution remain NOT_EXECUTED. See `scripts/actor-protocol-typestate-par-v1.mjs` and `tests/actor-protocol-typestate-par-v1.test.mjs`. Align with [Paper 70](https://github.com/atto-lang/atto-lang.github.io/pull/326) and [Rust #517](https://github.com/atto-lang/atto-source.rs/pull/517).

## P2: inductive endpoint-conservation model (abstract, executable SMT)

[FileSession induction](../formal/par-endpoint-conservation-v1.smt2) is a separate mathematical abstraction of a single unary conversation, not the role-admission model or a guest backend. The one owned resource occupies exactly one of handle, pending obligation, completed, or failed: H + P + D + F = 1. The seven transitions (prepare, admit, commit, reply, reject, abort, finish) preserve an inductive invariant from the initial state. Commit/reply counters are unbounded mathematical integers. Replies never exceed commits; a committed pending call has one unmatched commit. Only correlated-reply abstraction or known pre-publication rejection restores a live handle. Terminal completion requires Closed; aborted/completed phases have no outgoing transition. Repeated ReadFile is a state self-loop, not a termination proof.

Executed locally with libz3 4.13.3.0: 9 UNSAT negated safety obligations, 5 SAT feasible-operation controls, 2 SAT defective-operation witnesses (duplicated authority and premature reply). Executed source Git blob acae8ac890ab4efd2726c46953a33f401768eba4, SHA-256 f37be40f562285b2126690b20df16b23ff4f51fb0e94d091d65383300e2ef185. Hosted exact-head replay pending. Assumptions: single conversation, one outstanding transition, atomic abstract actions, nominal message/role resolution and correct correlation supplied externally. No actual actor scheduler, queue, counter overflow, stream behavior, restart handshake, durable commit, fairness, compiler preservation or runtime refinement is proven. These remain separate acceptance gates.

## P3: correlated reply and incarnation model

[Abstract receipt correlation](../formal/par-correlation-v1.smt2) strengthens P2 with a monotonic incarnation and per-incarnation request sequence. A reply can settle only the unique committed outstanding request and only when both identifiers match. Retirement settles the outstanding obligation; restart increments the incarnation before admitting fresh work. Rejected delivery is a no-op. A fresh incarnation is not resurrection of a retired endpoint. The counters are mathematical integers, so a concrete bounded representation must separately prove checked exhaustion and durable uniqueness. Correlation assumes authentic metadata; it does not establish cryptography, transport integrity, actual concurrency, or refinement of any backend. The two models have not yet been composed mechanically.

Local libz3 4.13.3.0 result: eight UNSAT negated obligations and four SAT controls (one legal reply, stale generation denial, duplicate denial, and a weakened-match witness). Exact tested SHA-256: 4ef8a53fd72be8c899ace96351b2e9f2347852ae3ec665a70da8ae292f5fc88a; Git blob d0549b83d13b9df0cb0e9a553a41e663dcb2e77e. Hosted replay pending. No guest or compiler claim.

## P4: unified bounded-identity unary lifecycle

[Combined abstract lifecycle](../formal/par-unified-lifecycle-v1.smt2) combines phase-exclusive ownership, the FileSession transition graph, correlated commit/reply and monotonic incarnation/sequence identities in one inductive model for any positive mathematical counter cap. Allocation and restart fail closed at exhaustion. Retirement settles the pending obligation; restart is a distinct incarnation, not restoration of an old handle. The initial induction attempt found a SAT counterexample: the invariant failed to bound committed operations by settled requests plus the unique committed pending operation. Strengthening this relation made preservation inductive. This is a model-invariant repair, not evidence of a production runtime bug.

Local libz3 4.13.3.0: 12 UNSAT safety obligations and 7 SAT controls, including stale-reply denial and two weakened-transition witnesses. Tested source Git blob 338d27cd7414a2b612a1e0a21fedab489f8490e3; SHA-256 2a0ce7ef42c6bd197e0d33db3160ae0d22e9ce549c95005450220563d1503b3d. Hosted replay pending. Ownership is represented by a single phase rather than independently mutable concrete tokens. This is not a machine-checked refinement mapping to earlier models or a backend. The model assumes authentic metadata, atomic events and a single conversation slot; machine arithmetic, durable identity allocation, parallel sessions, fairness, streams and guest behavior remain unverified.

## P5: finite shared FIFO cancellation and receipt identity

Two-session product with FIFO capacities 1 and 2, epochs 1–2, nonces 0–3, separate prepare/admit/commit/reply, explicit pre-admission rejection, uncertain cancellation retiring authority, and fresh incarnation after termination. Every representable receipt identity is examined, including foreign session IDs and stale/future sequence or incarnation. Executed exact exploration function in the JavaScript authoring isolate: 8268 states and 286240 transitions at capacity 1; 8660 states and 299960 transitions at capacity 2. All three deliberate defects (restore after uncertain commit, ignore epoch, ignore session) produced counterexamples. Bounded model only, not implementation or fairness/refinement evidence. Hosted replay pending. See `scripts/par-shared-mailbox-correlation-v1.mjs`.

## P6: concrete unsigned identity arithmetic

[64-bit bit-vector obligations](../formal/par-u64-identity-v1.smt2) prove that a guarded increment never wraps, never issues zero, and denies allocation at the maximum unsigned counter. A receipt requires exact conversation, incarnation and nonzero sequence identity; advancing either identity cannot accidentally match its predecessor. Eight negated safety queries were UNSAT and four feasibility/mutation controls SAT using local libz3 4.13.3.0. Exact Git blob 1d62d351bb047bdd3164f1bd116911eee4dc6938; SHA-256 4d779f5e1481bea8a0e8aa00adbc73d29e3e4a89389c64c1e84c93cca06688d3. This proves the arithmetic guard and equality predicate only: atomic allocation, durable uniqueness, conversation ID issuance, authenticated receipts, backend implementation and model-to-runtime refinement are separate obligations. Hosted replay pending.

## P7: packed reply-handle arithmetic

[Packed 32/32-bit handle obligations](../formal/par-packed-handle-v1.smt2) address the actual existing host-registry bit layout used in the Java, LLVM and .NET candidates, separately from P6's u64 counter. Within one registry with zero-based slot index below 65,536 and nonzero u32 generation, concatenation of the generation and one-based slot index is injective, round-trips both fields, never emits zero, and cannot alias its immediately preceding non-exhausted generation. Seven negated safety queries UNSAT and four controls SAT, executed locally with libz3 4.13.3.0. Git blob 1af5bd8672cab7bd03444003a4ae82e42fba4f80; SHA-256 def57790a5d940159d6fcaec1e4613a94db8020ec3dd2616815a88623251b054. Numeric handles remain diagnostic lookup keys, not authority: registry/incarnation authenticity, cancellation and settlement, safe allocation and concrete refinement require independent evidence. The slot bound is a shared pilot domain, not a claim that every backend constructor currently enforces that limit. No guest execution claim. Hosted replay pending.
