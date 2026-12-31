# 02 — Types, Values, Generics and Pattern Matching

**Status: DRAFT.**

## Class field declaration defaults: implicit `val` (accepted target)

In **ordinary class fields only**, a type-first declaration without an explicit binding modifier means `val`, **independent of the field's type**: `pub int count = 0;` means `pub val int count = 0;`, and `pub Foo child = new Foo();` means `pub val Foo child = new Foo();`. This applies to generic `T` fields too. Explicit `let` permits rebinding; `mut` independently requests writable referent access. Historical implicit-`let` is migration-only.

```atto
define class Person as
  pub string name = "Alice"; // implicit val: fixed binding
  pub mut List<string> items = []; // implicit val mut: fixed binding; writable referent if safe
  pub val int id = 42; // stable binding, no referent writes by default
  pub val mut List<int> scores = []; // stable binding, writable referent if safe
  pub final int birth_year = 1996; // exactly once (checked definite assignment)
  pub const int capacity = 100; // class field initializer must be constexpr
end
```

`let` and `val` govern **rebinding**; `mut` independently governs requested write access through an object reference, subject to ownership, readonly receivers, existing borrows and actor boundaries. `const` prevents rebinding and requires compile-time evaluation for ordinary class fields; the runtime-once `os.read_env` exception is **only** for file/module-level `define const` declarations. `final` requires exactly one assignment and may permit checked deferred construction-time initialization only where a backend can prove it; this differs from a `val` initialized at declaration/construction. No combination may evade the borrow checker. A bare local `int x = 5;` keeps its existing meaning of `const int x = 5;`, rather than the class-field default.

This is an accepted *semantic target*, not a claim that every backend already distinguishes `final`, `val`, `const` and `mut` in typed IR. Native/independent backend parity is pending. Normative implementation guide: [atto-spec class field binding defaults v2](https://github.com/atto-lang/atto-spec/blob/main/language/class-field-binding-defaults-v2.md); executable requirements: [atto-platform-conformance v2 registry](https://github.com/atto-lang/atto-platform-conformance/blob/main/contracts/class-field-binding-defaults-v2.json).


A runtime `val` binding is not by itself deep immutability. Typed local `const` requires compile-time evaluation and frozen constant data; explicit `const mut` materializes a fresh owned mutable instance per execution, never a mutable pooled alias. See [chapter 27](27-implicit-const-and-const-mut.md).

## Type system

AttoLang is statically typed and **nominal by default**. Two classes with the same fields are not automatically interchangeable. Explicit structural compatibility is permitted at designated call boundaries using `structural` or `struct{...}` / `structural {...}` forms after type-checker admission; structural typing is not a universal runtime cast.

Class, trait, interface and type-alias **declarations are types, not runtime values**. Class instances remain valid parameter and result values; static member receivers are compiler-only. Value shadowing is lexical. See [type-declaration/value separation](../language/type-declarations-not-runtime-values-v1.md). Namespace aliases and explicitly admitted static type queries are governed by separate contracts; none implies a first-class runtime type descriptor.

Primitive families include booleans, signed/unsigned integral types, floating-point types, strings, bytes, arrays, records, enums, function references and typed handles. Exact widths, overflow modes, numeric promotion, float corner cases, and ABI packing require cross-backend tests. No backend may rely on host-language unchecked overflow. Dynamic integer overflow is an ordinary thrown guest error under the November 23 target; see [integer rules](17-primitives-and-core-types.md#integer-rules).

An immutable binding does not imply deep immutability of every reachable object. The ownership model controls mutation, copying, sharing and lifetime separately.

## Classes, records, structs, enums, ADTs

- **Class:** nominal identity and methods; declared fields have explicit ownership semantics.
- **Record/struct:** value/data oriented types. Structural matching and call compatibility require explicit admission.
- **Enum:** nominal variants; enum methods are intended; same-named variants from distinct enum types are not interchangeable.
- **ADT:** product/sum constructors with typed fields and proof-checked matches; overlapping constructors/patterns require static diagnostics.
- **Sealed / non-sealed classes:** intended hierarchy contracts; `sealed` bounds known subtypes for exhaustive checking, while `non-sealed` explicitly permits extension where policy allows.

```atto
define enum Status {
    Pending,
    Ready,
    Failed
}

fnc describe(status: Status): string {
    return match status over
        on Pending -> "pending"
        on Ready -> "ready"
        on Failed -> "failed"
    end;
}
```

This is the **TARGET canonical idiom**, not a claim that each spelling executes in every backend. Field-bearing patterns support a whole-variant scoped borrow using `on Run { job_id, payload } as r`; the borrowed view `r` is narrowed to the selected variant. See [chapter 27](27-typed-enum-pattern-aliases.md).

## Generics and overloading

`T` and multi-parameter generics are monomorphized or otherwise represented with **equivalent source semantics** on every backend. Defaults and named generic arguments are design targets:

```atto
fnc build<A=int, B=bool, C=B>() -> A ::
  return default_value<A>()
end

val x = build<A=int, C=bool>()
```

A generic default can depend on an earlier parameter. Callable overload resolution is **arity first**, then admitted nominal distinctions (particularly nominal enum types), rather than guessing between shape-compatible structural candidates. Ambiguity must be rejected.

"Arity" is a range, because of omittable and rest formals ([chapter 03](03-functions-and-effects.md)). A candidate with `r` required formals, `o` omittable formals and no rest formal accepts any supplied argument count `n` with `r ≤ n ≤ r + o`; with a trailing rest formal it accepts `n ≥ r`. A trailing closure counts as one supplied argument. Resolution is:

1. Keep the candidates whose arity range contains `n`.
2. Among those, keep the candidates whose formals admit the arguments' static nominal types.
3. Exactly one candidate MUST remain. Zero is a "no matching overload" error; two or more is an ambiguity error. Labels, defaults and return types never break a tie.

Declaring two overloads whose arity ranges overlap **and** whose formal types cannot be told apart nominally SHOULD be diagnosed at the declaration, not only at call sites.

## Named generic type parameters and specialization (v1 target)

A **generic declaration** introduces *type-parameter identifiers*, optionally with type defaults. A **specialization** binds those identifiers to type arguments; it does not create a runtime object or perform an expression side effect. Illustrative source (not yet a five-backend execution claim):

```atto
define class Box<T, Alloc=DefaultAllocator> as
  T value
end

val box: Box<Alloc=PoolAllocator, T=int>
val vector: Vector<T=int>
val array: Array<T=int>
val list: ArrayList<T=string>
val same: Box<int, Alloc=PoolAllocator>
```

`Vector<T=...>`, `Array<T=...>` and `ArrayList<T=...>` are **conditional on those nominal types actually declaring a generic parameter named `T`** in the imported standard library or package. The spelling is not a promise that all three are implemented or equivalent on every backend. Existing collection shape notation such as `Vector[int]` is a separate bracketed **sequence-shape** channel; it must not be silently rewritten as `Vector<T=int>`. Existing `<rank=2>`, `<messages=...>` and other type/storage metadata are likewise a separate, declaration-validated metadata channel, never an undeclared generic parameter.

The same generic-binding algorithm applies to class, interface, trait, actor, alias, function and method type parameters, where those declarations are supported:

1. Resolve the nominal declaration and its ordered generic formals before binding; compare parameter names **case-sensitively**. A `name=Type` binding is permitted only for a declared generic formal of that name; metadata keys are admitted only by their own explicit schema. Unknown keys, duplicate keys (including positional + named collisions), excess arguments, positional arguments after the first named argument, and ambiguous metadata/generic key collisions are errors.
2. Positional arguments fill successive declaration slots from the beginning. Once a named argument occurs, all subsequent type arguments must be named. Named arguments can appear in any order after the positional prefix; canonical semantic identity is **declaration order**, never textual label order. `Box<T=int, Alloc=PoolAllocator>` and `Box<Alloc=PoolAllocator, T=int>` denote the same specialization.
3. Apply explicit bindings first, infer only where inference is permitted and unambiguous, then expand defaults in declaration order. A default may reference only earlier declared formals (e.g. `C=B`). Reject missing required formals, conflicting inferred and explicit types, forward references and cycles. Non-trailing defaulted formals may be omitted by **name**; positional omission never shifts later supplied positional arguments into a different slot.
4. Resolve defaults and type aliases in the defining module's type environment, then substitute already-bound earlier parameters. Reject unbound type names, non-type values in type slots, invalid constraints, arity mismatch and alias recursion before code generation. Type argument erasure or host-language reflection cannot change observable specialization identity.
5. A formatter may canonicalize spelling only when proven semantically equivalent. It must preserve the identity of generic versus metadata versus sequence-shape parameters, source spans, and the declared type of each argument. Tree shaking, static registries, instantiation caching and AOT specialization keys must use the same fully resolved ordered type vector.

### Named-specialization negative and lifecycle cases

Type arguments are **types**, not runtime expressions. At a **use site** such as `Container<T=string, U=T>`, the right-hand `T` resolves in the type scope surrounding that use (for example an enclosing generic formal named `T`); it never refers to `Container`'s own `T` formal or to the `string` just bound to it. If no `T` is in scope at the use site, the specialization is rejected. Only a **declaration** default (such as `Second=First` in `Pair<First, Second=First>`) refers to the declaring type's earlier formals. Named-call labels such as `make<T=string>(value: x)` are runtime-value binding keys and belong to a distinct namespace. A generic type may declare a formal named `Item` instead of `T`; `Vector<T=int>` is legal only if that particular imported Vector declaration really exports a type formal spelled `T`.

For example, for `Pair<First, Second=First>` the bindings `Pair<Second=string, First=int>` and `Pair<int, Second=string>` must yield the same ordered type vector. `Pair<First=int, First=string>`, `Pair<int, First=string>`, `Pair<Second=string, int>`, `Pair<Third=int>` and `Pair<First=42>` must be rejected. A declared default may reference earlier parameters after explicit bindings/inference, but may not reference a later formal, itself, or an unrelated runtime value.

A specialization cache key MUST include the resolved **nominal declaration identity** (module/package/version/visibility context, including hot-load generation as applicable), its ordered fully resolved type vector, and any independently declared compile-time layout metadata. A compiler MUST derive and authenticate this identity from the resolved declaration graph, not from a user-supplied display label. Layout metadata must be schema-validated and serialized in stable key order before specialization cache lookup; identical textual type vectors from distinct nominal declarations never alias. Source-free reference oracles may exercise this key structure but do not prove compiler-owned identity or guest lowering. A type-vector-only string key is not globally unique. Alias expansion, bounds and privacy checks occur before a specialization is published, and a failed binding must not leave a partially cached specialization. Compile-time defaults must never trigger runtime effects.

For generic functions/methods, value-argument name binding and type-argument name binding are **separate phases**: first resolve the callable and bind labeled runtime values against its declared value formals; then infer any remaining type arguments from those matched formal/actual pairs. Explicit generic types cannot be silently overridden by inference. Calls whose type-argument or value-argument binding is not supported on a target backend must fail closed before emitting executable IR.

## Generic delimiters and designated collection type notation (owner decision 2026-11-25)

**Accepted syntax target; backend execution not verified.** Generic declarations and explicit generic specialization use angle brackets exclusively: `Container<T>`, `identity<T=int>(value: 42)`, `Vector<T=int, N=3>`. Square brackets are not a general generic argument alias. In particular, reject `define class Container[T]`, `identity[T=int](42)` and `Vector[T=int, N=3]`. Ordinary indexing and collection literals retain their existing grammar.

Designated collection type references admit positional type-only shorthand: `Array[int]` = `Array<int>`, `Map[string, int]` = `Map<string, int>`, and `List[int]` = `List<int>`. Resolve the actual designated standard collection declaration, not a name string: a user-defined or shadowing type with the same name does not gain shorthand. Named generic arguments, const arguments and layout selectors require angle brackets even on these collections. Do not broaden this exception to Option, Result, arbitrary user types, or generic invocations without an independent language decision. Existing sequence-shape syntax, if admitted by a separate contract, is not an alias for general specialization.

`Tuple[int, int, int]` has arity three; `Tuple[string, int, bool, bool]` has arity four with ordered heterogeneous element types. No separate count argument is supplied. `Tuple[int, 3]` is invalid: the second slot is a type, not a size. Tuple order, multiplicity, arity and each resolved type participate in identity. Tuple values with the wrong arity or element type fail type checking. This does not adopt user-defined variadic packs or angle-bracket Tuple notation by implication.

When a resolved declaration admits a const formal, e.g. `Vector<T, const usize N>` in the fixed-size profile, the explicit forms `Vector<int, 3>`, `Vector<T=int, N=3>` and `Vector<N=3, T=int>` denote the same specialization. A dimension is an evaluated, typed compile-time value, not a type. The fixed-size profile does not silently redefine a preexisting dynamically sized Vector declaration. See [const generics](../language/opaque-newtypes-bounds-const-generics-v1.md) and [layout generics](27-collection-layout-named-generics.md). Reject wrong argument kinds, runtime values, overflow, duplicate/unknown labels and missing required formals before code generation. Canonical keys include nominal declaration identity and the ordered typed argument vector, not delimiter spelling or named argument order.

Matching delimiters are mandatory at each nesting level: `Map<string, int]` and `Map[string, int>` are syntax errors, while `Map<string, Array[int]>` has individually matched pairs. Parsing must distinguish comparison/shift operators, indexing, tuple/record literals, runtime argument labels (`value: 42`) and compile-time generic labels (`T=int`) using grammar context and resolved declarations. Do not repair malformed syntax by token replacement or by attempting a different grammar after a failed type check. Formatters must preserve semantics, reject mismatched delimiters and never rewrite arbitrary square brackets into angle brackets.

## Option, Result and propagation

`Option<T>` has `Some(T)` / `None`. `Result<T,E>` has `Ok(T)` / `Err(E)`. Operations include `map`, `and_then`, `map_err`, `unwrap_or` and explicit conversion. `unwrap_safe` is a reserved name whose semantics are not yet specified (PROPOSED); implementations MUST NOT ship it under that name until a contract exists. A failure represented as data is not an exception effect.

Postfix `value?` is the target early-return operator: `None` or `Err(error)` exits the enclosing eligible callable without converting into `throw`, `raise`, or `panic`. `unwrap()` asserts presence and **panics** on absent/error variants. Do not silently flatten nested `Option` or `Result` types. The precise one-layer `map`, `and_then`, `map_err`, nested-ADT `transpose`/`flatten` equations, and the requirements for error-domain identity are specified in [the nested functor contract](23-functors-and-nested-adts.md).

**Eligibility of `?` (TARGET).** The *eligible callable* is the innermost enclosing `fnc`, method, lambda/callback or `nb { }` Task body. `?` never crosses that boundary: inside a `handle_state(critical-write |s| -> { ... })` callback it returns from the callback, not from the enclosing `receive`. With operand type `Option<U>` the eligible callable MUST return `Option<_>`. With `Result<U, E>` it MUST return `Result<_, E>` with the **same** `E`. There is no implicit error conversion and no `Option`↔`Result` conversion; mismatches are compile errors (use `map_err` or another explicit conversion). `?` is rejected inside `defer` and `finally` bodies, at module top level, and in `const` initializers. On early return, owned locals are dropped and `defer` blocks run exactly as for an ordinary `return`.

```atto
fnc parse_port(string input) -> Result<int, ParseError> ::
  val port = parse_int(input)?
  return Ok(port)
end
```

Postfix `?` execution is not certified on all backends; see [conformance](11-conformance.md).

## Symbols and matching

Symbol literals use a leading `#` followed by an identifier: `#ready`, `#one_for_all`. An unquoted symbol ends at the first character that cannot continue an identifier, so `#with spaces` is the symbol `#with` followed by the identifier `spaces`, never one symbol. A symbol that contains spaces or other non-identifier characters needs a delimited form; `#"with spaces"` is PROPOSED (S-49). A string `"#ready"` is a different value. Core/standard symbol identity may be shared across isolates; arbitrary user symbols are not cross-isolate-identical by default. `define pub symbol #ready;` is a target declaration form. Colon-prefixed symbols are not accepted. Shared symbol storage has one owning interning domain; published immutable values admit reader loans, and interning-table mutation requires exclusive authority. Shared storage does not change the equality or cross-isolate identity rules above. The [distributed symbol identity v1 target](../language/distributed-symbol-identity-v1.md) refines identity with persistent declaration UUIDs, independently of registry location; namespace resolution and tenant authorization remain separate from UUID equality. Existing name-based profiles are not silently migrated.

The singleton declaration keyword is `singleton`, not Scala-style `object`. Singletons and symbol storage use the shared-memory single-owner/reader-writer model; singleton identity alone grants no mutable access. See [chapter 22](22-concurrency-and-shared-ownership.md) for the ownership and lifetime target; full declaration grammar and backend admission must be tested before claiming support.

`match` destructures values/patterns, `switch` dispatches on equality/constant cases, and `if x is type Dog dog` performs nominal refinement. `x as T` is a checked cast; `x as? T` returns `Option<T>` on mismatch. No dynamic reflection is required merely to implement a source-level type test when static metadata is enough.

### Match arm introducers

Ordinary patterns require `on`, including literals, constructor patterns without `is`, and the wildcard `on _`. A type-test pattern may begin directly with `is`; `on is` remains equivalent input syntax. This rule applies to statement and value matches, with explicit or piped subjects, and either outer delimiter. The formatter prefers `is` for a type-test arm and must preserve comments and arm boundaries. It must not remove `on` from any other pattern.

```atto
const int x = match value over {
    on 42 -> 100;
    is int -> -20;
    on _ -> 0;
};
```

A literal arm followed by a type-test arm is an ordered specialization: the literal is tried first, then the type test, then the remaining fallback. This narrow overlap is permitted without `match first`; other overlapping explicit patterns retain the existing proof rules. Unreachable arms remain diagnosable, and the fallback is needed only where the subject domain is not already exhausted. Both spellings of the type-test arm have identical binding, guard, ownership and evaluation semantics. Use an explicit semicolon or comma after an expression arm before a bare `is` arm so that an infix type test inside the expression is not confused with the next arm. No change to switch or select syntax is implied.

Overlap, priority (`match first`), exhaustiveness, numeric equality (`1` versus `1.0`), wildcard arms and Symbol identity must be specified and tested consistently; their unsettled edges are catalogued in [open questions](12-open-questions.md).


### Value and type membership arms (v1 target)

The canonical arm heads are `on pattern`, `in collection_expression`, `is type_ref`, and `is in [type_ref, ...]`. Keep legacy `on is T` as input compatibility; no new `ons` keyword. For switch, preserve existing case/on/default spellings and admit the same membership and type heads in the typed over form. Existing result annotations, guards, and arm body delimiters remain independent.

```atto
return match value over
    on 42 -> 100,
    in [0, 1, 2] -> 10,
    in allowed_values -> 20,
    is in [int, long] -> 30,
    is String -> 40,
    on _ -> 0
end;
```

- Evaluate the subject once. Attempt arms in source order, evaluate a collection expression once only when reached, and evaluate its guard only after membership succeeds. Execute exactly one selected body; no fallthrough. Membership is the existing checked value-equality relation, not conversion, pointer identity, or pattern destructuring. `on [1, 2]` tests the whole array where supported; `in [1, 2]` tests its elements. Empty value collections match nothing. Finite arrays, sets, lists and ranges are targets; runtime iteration must preserve effects, borrowing, bounds and termination constraints. No implicit copying or allocation for constant lists.
- `is in [T, U]` is a disjunction of ordinary type tests, not an array of runtime values. Resolve every member as a type, require a reifiable or statically provable test, preserve nominal/generic identity, and reject unknown or duplicate canonical types and empty type lists. No automatic conversion or dynamic reflection. Type-list bindings narrow to the union of admitted alternatives, with the same capture qualifiers, scope, ownership and guard rules as single-type tests. Runtime type descriptor collections and comma-only type shorthand are deferred pending separate contracts.
- An earlier unguarded literal or membership arm may specialize a later broad type arm. Diagnose statically provable fully unreachable arms, duplicate constant alternatives and partial redundancy; guarded arms do not establish unconditional coverage. Dynamic collections do not establish exhaustiveness without a proof. Type-check even unreachable bodies before optimization; reject unsupported representations rather than emit misleading artifacts. No blanket exemption for unrelated overlapping structural patterns.
- In ordinary expressions the equivalent predicates are `x in values` and `x is in [T, U]`; preserve existing negation and identity syntax. This proposal does not introduce a new spelling for negation.
- Formatter preserves the distinction between value arrays and type lists and the bracket/comma boundaries, including nested generic type arguments. Require explicit separators between expression arms. Canonicalize legacy syntax only with verified equivalent parsing. No change to select.
- Verify exact-head real guest compilation/execution, negative no-artifact diagnostics, once-only evaluation, guard fallback, overlap, and formatter round trips independently on every backend. This is a language target, not an implementation receipt.


### Compile-time Pattern constants and collections (v1 target)

```atto
const Pattern p1 = on 5;
const Pattern p2 = is int;
const Pattern p3 = in [5, 6, 7];
const Pattern[] z = [on true, on "x", is Foo, in [1, 2, 4, 5]];
type X = int | bool;
const Pattern[] type_patterns = [is int, is bool];

match value over
    on p1 -> 1,
    in z -> 2,
    is in type_patterns -> 3,
    on _ -> 0
end
```

- `Pattern` is a compiler-intrinsic compile-time category, not a runtime object, class descriptor, callable or erased Any value. `Pattern[]` is a finite immutable compile-time sequence. The type of a pattern expression is distinct from the type of the values it matches. Neither category has a runtime representation, ABI, heap allocation, reflection, serialization, actor message or runtime function parameter/result. Ordinary arrays of values keep their existing meaning.
- Pattern constructors reuse arm heads `on P`, `is T`, `is in [T, U]`, and `in C`. In pattern constants all captured operands, collection contents and type references must resolve at compile time. Binding-free structural and constructor patterns are targets; binding patterns, guards on stored patterns, effectful expressions and runtime captures are deferred, not silently discarded. An arm using a stored pattern may have an ordinary guard evaluated only after the pattern succeeds.
- `on p` applies a resolved Pattern constant; `in z` applies the ordered disjunction of a Pattern collection; `in [on 1, is Foo, in [2, 3]]` is an inline pattern set. `is in z` requires a statically known collection containing only type-test patterns; mixed value/type collections are rejected in this context. `is X` uses a transparent type alias through the ordinary type resolver. Types themselves are not runtime values or ordinary array elements. Mixed Pattern/value arrays are rejected rather than coerced.
- Resolve names lexically and check all alternatives against the subject domain, using canonical type identity and the existing value-equality relation; never interpret source strings as patterns. A Pattern name must not be confused with a new binding pattern. Unknown names, cyclic dependencies, ambiguous shadowing, mutable declarations, escaping uses and runtime construction fail closed. Initial compiler slices may reject unsupported scopes or alternatives explicitly. Finite implementation budgets must diagnose expansion overflow rather than truncate or duplicate effects.
- Flatten statically known pattern sets into typed pattern IR before exhaustiveness/reachability analysis and optimization. Evaluate the subject once, retain source order across arms and short-circuit alternatives; execute one arm body. Diagnose duplicate or completely shadowed alternatives where provable; guards do not add unconditional coverage. AOT code may use direct comparisons, tagged-union discriminants, closed-world nominal type tests or eliminate statically proven checks. No runtime type collection or pattern interpreter is required.
- Named sets, inline sets, aliases and single pattern constants share the same checking and lowering rules as equivalent direct patterns. Formatter must preserve constructors, delimiters, comments and names. Conditional/switch integration is a target; no change to select. Require exact-source positive guest executions and negative no-artifact tests independently for each backend.


#### Shared typed pattern representation (compiler contract)

All frontends resolve reusable pattern declarations to the same semantic nodes as direct arm syntax. Backend-specific AST spelling is unrestricted; the following tagged representation defines the information that must survive resolution, not a new public runtime ABI:

| Node | Required checked information |
| --- | --- |
| Literal | Canonical value type and value identity (including portable Symbol identity) |
| TypeTest | Canonical resolved type identity, including generic arguments and nominal/structural distinction |
| ValueMembership | Compile-time literal members, or a typed collection expression with evaluation/effect and borrowing facts for an ordinary runtime arm |
| AnyOf | Nonempty ordered alternatives, with no implicit variable capture |
| Constructor / Structural | Resolved constructor or shape identity, field paths, child patterns, and checked binding information |
| Wildcard | Whole subject domain; explicit bindings require hygienic lexical scope |

During compile-time resolution, Pattern references and Pattern[] references are distinct categories; aliases resolve to canonical type identity, and named patterns are expanded with bounded cycle detection. Stored pattern nodes contain only compile-time-known operands. Mixed scalar pattern sets remain valid declarations even when some alternatives cannot match a particular subject; the checker must validate the entire set, diagnose proven redundant alternatives as appropriate, and never coerce one scalar type into another. An entirely impossible arm is rejected. Integer and boolean literal equality remain distinct.

Every checked arm has a single body, optional guard, subject domain, and source provenance sufficient for diagnostics. Lower to a once-evaluated subject temporary, checked decision branches, then a shared guard and body. Coverage derives only from unguarded arms. Direct and named equivalent patterns must produce observationally equivalent guest behavior; canonical IR equality is a useful stronger backend-local regression, not a substitute for execution. No Pattern/Pattern[] value survives into guest ABI or storage. Reject unknown node kinds, unresolved references, malformed/cyclic imported data, incompatible captures, and exceeded expansion limits before artifact emission. The initial 64-alternative/32-nesting/128-declaration budgets in restricted compiler candidates are profile restrictions, not language-wide maxima. Future structural/binding nodes require their own execution evidence.

## Wire portability

Serializable network values and same-domain `Sendable` actor messages are not identical capabilities. Wire encoding must be versioned; native pointers, mutable actor state, host exception objects, code pointers and execution capabilities never cross the wire as raw values. `Result`/`Option` encode/decode round-trips require exact shared test vectors.
