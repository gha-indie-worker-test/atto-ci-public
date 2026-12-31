# Contextual specialization — core feature, draft v1

Owner direction: #293. This contract is independent of allocation; allocator selection is an application. Draft declaration grammar, not a certification of any backend.

## Syntax and resolution

```atto
define class Scale as
    pub static fnc apply::(int factor)(int value) -> int {
        return factor * value;
    }
end

const x = Scale::(2);
const y = x.apply(42);
const z = Scale::(3).apply(42);
```

The expression `T::(context)` binds a statically resolved nominal owner, its generic arguments and an explicitly declared context schema. It produces a typed value, not a runtime-created type or allocated instance of T. Immediate member calls are shorthand for binding followed by invocation. Context expressions evaluate once, left to right, at binding time; ordinary arguments evaluate at call time. Context parameters are not ordinary arguments. No ambient lookup or implicit allocator substitution. Named arguments, multiple members and the exact type-level schema declaration are proposed extensions to the single-member declaration above; reconcile before admitting them.

Context binding is a distinct postfix grammar, not the existing qualification or callable body syntax. Preserve ordinary constructor calls, existing `::` forms and expression copy/update `with`. Preserve nominal visibility, arity, generic constraints, effects and static/instance separation. No dynamic reflection, rebinding of self, or invocation of undeclared members.

## Ownership

A bound value has a nominal owner plus typed captured context, with lifetime, effects and transfer properties derived from captures. Copy only when all captures permit Copy; move-only capabilities consume under ordinary move rules. A reusable loan may be used for repeated calls subject to borrow rules. Const freezes a binding, not the allocator or resource. Binding may neither manufacture nor amplify authority, extend a loan, permit actor escape, bypass quota/revocation, or turn a local resource into a Sendable value. Passing, returning, storing and capturing bound values are part of the full feature, but require actual typed representation and ownership checking. An unsupported profile rejects before emission.

## Allocation is separate

`new Foo(args) with heap` selects a typed allocator for primitive reference construction. `Foo::(heap).new(args)` invokes a declared contextual factory. `make Point(args)` constructs a value. `Foo.new(args)` / `Point.make(args)` are programmable factories; neither spelling alone fixes allocator, physical placement or pointer width. Preserve #280's current struct allocation restriction pending explicit boxing design. Heap capture requires verified resource lifetime and provenance; no fallback to a different heap.


## Context representation and explicit construction — proposed next-stage contract

The scalar profile may eliminate a bound value entirely, but the full language must represent a nominal owner, a resolved context schema and ordered typed captures as a first-class value. The representation inherits the most restrictive ownership, lifetime, transfer and effect constraints of its captured capabilities. A declaration, an ordinary static method, an allocator and a bound factory are distinct entities. Binding a context must not construct an instance, acquire storage for an instance, or implicitly create a reference. The general declaration spelling and multiple-member schema are still draft.

- Validate context shape, visibility, type and ownership before emitting executable code. Evaluate each context expression exactly once, in source order. For named contexts, source evaluation order is distinct from declaration slot order; duplicate, unknown or missing fields deny. No runtime type construction or reflection is implied.
- Preserve ordinary argument evaluation order at invocation, and reuse the already-bound captures without evaluating their source expressions again. Copying a factory is allowed only where all captured authority is independently Copy; moving or borrowing uses the usual ownership rules. A scalarized representation must be observationally equivalent to the first-class value.
- Primitive `new Foo(args) with allocator` is reference construction; `make Foo(args) with allocator` is value construction with the selected context for any required backing storage. Neither spelling intrinsically selects stack versus heap. A contextual member `Foo::(allocator).new(args)` or `.make(args)` is a declared factory and is not automatically equivalent to primitive construction. Establish its checked allocator/constructor contract explicitly.
- Proposed direct-with evaluation order: resolve type and constructor statically, evaluate ordinary operands left-to-right, evaluate the explicit allocator operand once, validate capability and reserve storage before running the constructor. For the bound-call spelling, the context is evaluated before ordinary arguments because binding is a separate expression. These two spellings are equivalent only under the relevant evaluation and effect conditions. This order is a proposal for owner review, not an already ratified grammar rule.
- On allocation failure or constructor failure, no usable object or value may be published. Roll back exactly the initialized fields/resources in reverse initialization order and release the exact reservation once; never silently switch allocators. Preserve the original failure and the language's cleanup-failure precedence. Allocation counters and quota effects cannot be optimized away unless observational equivalence is proved.
- A captured allocator handle must validate owner, region lifetime, allocator generation and revocation at use. An actor-private context cannot be sent to another actor by copying or wrapping the bound value. Suspension retains the lifetime/ownership proof, while actor retirement and hot upgrade fence stale generations. A returned or stored factory cannot outlive a borrowed capability.

Additional acceptance targets: direct-with operand ordering with side effects; positional versus named evaluation order; context value passed and returned without allocation; two contextual methods sharing one schema; whole-factory move and denied duplication; constructor rollback at each partially initialized field; quota failure without fallback; stale-generation invocation; actor-private context send denial; arena closure while a bound loan remains live; nonescaping factory elimination with identical failure and quota observations. These are NOT_EXECUTED for the general profile.

## Implementation admission

- The Rust/Wasm initial scalar slice at [atto-source.rs#750](https://github.com/atto-lang/atto-source.rs/pull/750) lowers a single source-local public static member with an int/bool context and scalar result into checked static dispatch and immutable slots. It does not implement general first-class values, multiple methods, generics or resource contexts.
- The general AST/HIR must represent BindContext, the nominal context schema, captured values and InvokeBoundStatic independently; scalar token lowering is not the normative IR.
- Backends must share resolution, evaluation order, diagnostics and ownership behavior. HDL/realtime may reject unsupported profiles explicitly; no artifact on semantic denial. No claims of parity from host parsing alone.

## Required target fixtures (all NOT_EXECUTED here)

| ID | Scenario | Target outcome |
|---|---|---|
| CTX-01 | direct call with factor 6 and value 7 | guest returns 42 |
| CTX-02 | bind mutable scalar n=3, change n to 9, call twice and add direct call | guest returns 41 |
| CTX-03 | independent bindings 2 and 3, each called with 4 | guest returns 20 |
| CTX-04 | side-effecting context expression and repeated calls | one context effect, per-call argument effects |
| CTX-05 | incompatible context type/name/arity | reject, no artifact |
| CTX-06 | incompatible ordinary argument type/arity | reject, no artifact |
| CTX-07 | private or instance member selected | reject, no artifact |
| CTX-08 | generic owner with typed context and multiple members | guest execution |
| CTX-09 | pass and return bound Copy context | preserve capture and nominal identity |
| CTX-10 | moved unique context reused or duplicated | reject, no artifact |
| CTX-11 | bound factory escapes borrowed heap or owning actor | reject, no artifact |
| CTX-12 | revoked resource, allocation failure or heap exhaustion | defined failure, no fallback |
| CTX-13 | legacy qualification, callable body and with grammar | unchanged behavior |
| CTX-14 | format and reparse direct/stored/named context forms | equivalent AST |
| CTX-15 | unsupported profile, including dynamic hardware allocation | precise rejection and no artifact |

Evidence must include exact source head/tree, actual stepful compiler and guest results, expected diagnostic/no-artifact results and profile limitations. No parser-only or zero-step run counts as guest parity.

## Allocation and placement integration — candidate hardening contract

Keep context binding, typed storage reservation, object construction and physical placement independent. The owner examples `alloc! Particle`, `new Particle(...) at s`, `new Foo(...) with heap`, and `Particle::(arena).make(...)` must not be collapsed into one untyped allocation operation. The exact reservation result type, placement grammar, and destructor API remain subject to reconciliation with the existing allocation/struct proposals; this section does not admit new syntax or relax the current struct restriction.

- **Binding:** resolving and capturing a context cannot reserve instance storage or publish an instance. Capture expressions can have their own declared effects; optimizing away the bound representation must preserve those effects, order, failure, and quota observations. No runtime reflection, guest JIT, or mandatory managed allocation.
- **Reservation:** a successful typed reservation has an allocator/domain identity, generation, size, alignment, and unique ownership or equivalent verified provenance. A failed reservation publishes no storage token. Placement must consume or exclusively borrow a compatible valid reservation under the checked ownership contract; wrong type/layout, stale generation, already-initialized storage, and foreign ownership deny before construction. The exact post-placement ownership API is a proposal, not a newly approved language spelling.
- **Construction:** track reserved, initializing, live, cleaning, and released states distinctly. Publish only after complete initialization. Failure and cancellation before publication clean exactly the initialized fields in reverse initialization order and release the reservation once. Normal destruction uses the same ownership-aware cleanup machinery. A partially initialized or released location is never an ordinary usable value.
- **Allocator capability:** bind-time capture is not a promise that an allocation will succeed later. Revalidate region lifetime, generation, revocation, ownership and quota at use; no fallback to an ambient, process-wide, or managed heap. Normal arena closure cannot invalidate a live loan; forced retirement must quiesce operations and complete cleanup before retiring the generation. A stale captured capability cannot initiate new storage use. Reuse and transfer follow the capture's actual ownership rules.
- **AOT:** keep BindContext, InvokeBoundStatic, reservation, construction and placement distinct through typed IR until a verified optimization proves equivalence. Reject unsupported allocator/placement profiles before artifact emission; scalar or host-only execution cannot certify allocator-backed native guests.

### Additional acceptance gates (general implementation NOT_EXECUTED)

| ID | Required observation |
|---|---|
| ALLOC-CTX-01 | Bind a factory and drop it without a call: no instance reservation or constructor execution. |
| ALLOC-CTX-02 | Reuse a factory for two allocations: one context evaluation, separate reservation and construction effects. |
| ALLOC-CTX-03 | Explicit placement: correct storage size/alignment/type/owner; no second implicit reservation. |
| ALLOC-CTX-04 | Inject failure at reservation and each initialization boundary: no publication, exact reverse cleanup, one release for each successful reservation. |
| ALLOC-CTX-05 | Reject stale, foreign, moved or already-initialized storage/capability; no artifact for static denials. |
| ALLOC-CTX-06 | Normal close with a live loan denied; forced retirement quiesces and cleans before generation invalidation. |
| ALLOC-CTX-07 | Quota denial cannot fall back to any other allocator; compare optimized and unoptimized observable effects. |
| ALLOC-CTX-08 | Run identical typed guests across backends, record allocator counters, artifact provenance and strict AOT evidence; distinguish host GC from Atto-owned storage. |

The bounded executable reference model [context-factory-lifecycle-v1.js](../formal/context-factory-lifecycle-v1.js) explores one allocator generation, one storage slot, at most two reservations, and two initialized fields. It checks reservation/release accounting, field cleanup counts, publication eligibility, binding without storage acquisition, loan-close denial, retirement fencing, and foreign/quota denial. Negative controls must fail the transition invariants. This is a design-model check, not a production implementation proof: it does not establish reverse field identity order, real pointer/ABI validity, concurrent linearizability, liveness, cancellation delivery, compiler refinement, or general backend parity. Those require separate evidence.

## Type-level contextual schema and named binding — owner-approved direction (2026-11-29)

This section advances the declaration/named-argument direction in #293 and supersedes earlier statements that these features are merely speculative. It specifies a candidate detailed grammar and implementation contract; no backend admission is implied.

```atto
define class Scale::(int factor, int offset) as
    pub static fnc apply(int value) -> int {
        return factor * value + offset;
    }
    pub static fnc bias() -> int {
        return offset;
    }
end

const s = Scale::(offset=2, factor=6);
const result = s.apply(7); // 44
const bias = s.bias();     // 2
```

```atto
define class HttpClient::(
    NetworkContext nc,
    Allocator alloc,
    LoggingContext lc
) as
    // Normal fields, constructors and methods; contextual factory implementations
    // explicitly select storage and retain any needed context under ownership rules.
end

const factory = HttpClient::(
    nc=network_context,
    alloc=actor_heap,
    lc=logging_context
);
const a = factory.new("https://example.com");
const b = factory.new("https://example.org");
```

The type declaration introduces a single ordered, typed schema shared by its contextual static members. Binding does not instantiate the nominal class, run a constructor, initialize instance fields or reserve instance storage. Ordinary constructor arguments remain distinct. A user-defined .new or .make method is resolved as an ordinary declared factory, with its actual result and effects; primitive new/make retain their existing semantics. No implicit constructor, allocator selection, or automatic retention of a context by an instance is generated.

### Proposed resolution and grammar details

- Type-level suffix: `class Name<generic-parameters>::(context-parameter-list) as ... end`, with the generic portion optional and existing parameter/type grammar reused. Initially support classes and public static members; expand to other nominal kinds and free functions only after their grammar and ownership behavior are checked. The class name remains nominally the same type; context schemas are not runtime-generated types.
- Existing member-level `static fnc apply::(int factor)(int value)` remains legal for types without a type-level schema. In the first type-level profile, reject a second member-level context schema on the same member rather than silently merge or shadow it. Preserve ordinary static members of uncontextualized types.
- All declared static members of a context-bearing class use the common schema in this first profile, even if a member does not read every slot. Instance methods and constructors do not have implicit lexical access to captured contexts; explicitly pass or store required values via checked ordinary fields and arguments. Direct access to a context-dependent static member requires a bound receiver. Do not infer context from ambient state.
- Bind named arguments using the declared names, independently of order. Preserve existing all-positional syntax for compatibility; reject mixing named and positional context arguments initially. Every parameter is required in v1; no implicit default, variadic or partial binding. Reject duplicate parameter declarations, unknown/duplicate/missing actual names, incompatible types and ambiguous resolution before emission.
- Evaluate actual expressions exactly once in written source order, including when names are out of declaration order. Store results in declaration slot order without re-evaluation. If a capture fails, stop evaluation and clean only the acquired prefix under ordinary ownership rules. Resolve the schema before evaluating guest operands.
- Context bindings introduce lexical symbols in contextual static bodies; disallow collisions with ordinary parameter names in this first profile. Use existing visibility and shadowing rules otherwise. Context captures are not mutable instance fields; mutability/ownership of referents follows their types. Context binding does not clone a move-only capability or extend a borrow. Returned/stored factories and instances must separately satisfy lifetime and transfer rules.
- Proposed precedence: `::(...)` is a postfix binding operation on a statically resolved nominal owner, after generic arguments and before subsequent member selection/calls. No unparenthesized alternative. Preserve namespace qualification, callable syntax, record colon capture and existing new/make/with/at forms.

### Typed lowering and backend obligations

Represent a resolved context schema (nominal owner, instantiated generics, typed ordered slots and ownership modes), a BindContext operation (source-order evaluation plus slot permutation), and InvokeBoundStatic (static callee plus previously captured slots and ordinary arguments). Keep reservation/construction separate. A bound factory may be represented as an inline typed aggregate of captures, or eliminated where equivalent. A runtime context value is data, not executable code; no runtime generic specialization, interpreter or JIT fallback. Any required backing allocation obeys the selected contextual allocation policy, with no implicit managed-heap fallback. Strict zero-GC admission requires evidence beyond native code generation, especially on managed hosts. Do not erase effectful captures or change failure/cleanup order during scalar replacement.

### Additional conformance requirements (all NOT_EXECUTED)

| ID | Scenario | Required result |
|---|---|---|
| NCTX-01 | Scale example above, named arguments reversed | 44 and 2, same stored factory |
| NCTX-02 | Equivalent positional binding | Same observations as named binding for pure actuals |
| NCTX-03 | Named binding with observable capture effects in reverse declaration order | Written evaluation order, correct slot assignment |
| NCTX-04 | Capture fails after first acquired context | No later evaluation; exactly-once acquired-prefix cleanup |
| NCTX-05 | Reuse bound factory across multiple members and multiple invocations | No recapture; correct per-call ordinary arguments |
| NCTX-06 | Duplicate schema names, duplicate/unknown/missing actuals, mixed actual forms, wrong type | Static diagnostic; no guest artifact |
| NCTX-07 | Context/ordinary parameter collision, unbound static call, member-level schema combined with type-level schema | Static diagnostic; no guest artifact |
| NCTX-08 | Binding without calling .new, then two distinct constructions | No instance reservation at bind; distinct instance initialization at call |
| NCTX-09 | Loan escape, move-only duplication, actor-private transfer | Static denial where provable; runtime lifetime/revocation checks per existing contract |
| NCTX-10 | Existing member-level syntax, qualification, colon capture, constructors and formatter roundtrip | No regression; AST equivalence |
| NCTX-11 | Generic owner with context schema resolved after generic substitution | Closed typed AOT specialization; no runtime compiler |
| NCTX-12 | Runtime scalar/context handle, stored bound value, optimized and unoptimized builds | Same guest observations, no mandatory GC or JIT fallback |

Existing CTX and ALLOC-CTX cases remain mandatory. Reuse the independent evaluation-order and lifecycle models (#364, #365, #370, #371, #374); extend them for shared schemas and named-slot validation, with mutation controls. Model success is not compiler refinement. All applicable compiler backends must execute unchanged canonical .atto guests and negative fixtures, with exact-head provenance, stepful CI, actual AOT artifacts and allocation/lifetime evidence. Until then record NOT_EXECUTED or explicit unsupported-target diagnostics; no parser-only parity claim.
