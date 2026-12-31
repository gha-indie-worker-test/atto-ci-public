# Pair literals and name-derived bindings — v3

**Status:** user-approved syntax; portable target, NOT_EXECUTED. This correction supersedes the contextual Pair arrow interpretation in contextual-collection-and-entry-literals-v1.md and the ordinary named-call restriction in the v2 aggregate constructor contract. Other v2 constructor and ownership requirements remain unchanged.

> **Version boundary:** the [recursive-product-v1 revision](recursive-product-literals-v1.md) supersedes this historical profile's delimiter and quoted-label rules in its explicit target: declaration-local parenthesized Records, typed empty Record (), brace-only anonymous Records, quoted static Record labels and arrow Maps. Historical vectors remain historical; do not run them as revised expectations.

## Nominal types and syntax

Pair<V> has a string key and a typed value. Entry<K,V> has an arbitrary typed key and a typed value. Tuple is positional, Record is identifier-field structural. Pair<string,V> is the v2 compatibility type spelling; other two-parameter Pair types reject. No implicit conversions between these kinds. Bare Pair in a heterogeneous collection or parameter denotes a checked existential value type, not unchecked Any; unsupported representation rejects.

```atto
const y := 5;
const Pair<int> p = "y" := 5;
const Pair<int> q = y := 5;
const Pair<int> explicit = Pair.of("y", 5);
const Entry<int,string> e = 5 => "444";
const Tuple t = (name := "Alice", age := 42, active := true);
const Record r = (name = "Alice", age = 42, active = true);
const Array<Pair> a = [age := 42, bop := "zzz", genr := true];
```

The four Pair declarations above produce key "y" and value 5. A bare identifier to the left of := is a literal lexical name, never a lookup, even if that identifier is bound. A quoted string key uses the ordinary decoded string value. Arbitrary computed string keys use Pair.of(key, value); arbitrary evaluated key expressions use => to construct Entry. The expected type never changes := into a Record or => into a Pair.

## Binding sugar

`const y := 5;` is exactly `const Pair<int> y = Pair.of("y", 5);` (with V inferred from the initializer). The same inferred-local binding sugar is supported for val and let, with their existing rebinding and referent permissions. The right operand is evaluated exactly once under the ordinary initializer scope, type inference, effects, constexpr and ownership rules. The binder is not introduced early by the sugar. A const initializer must be compile-time evaluable; val/let do not acquire a constexpr requirement. No new module-scope admission or implicit mut capability is introduced. The binding is a Pair, not its payload.

### Same-name declaration equivalence (2026-11-27)

In separate otherwise identical lexical scopes, `const x := 5;`, `const x = x := 5;`, and `const x = Pair.of("x", 5);` declare exactly the same nominal `Pair<int>` value, with `.key == "x"` and `.value == 5`. The first is declaration sugar for the second. Normalize both to a binding whose initializer is a Pair construction with a literal string key before name resolution; preserve distinct source spans for diagnostics. The left identifier inside the Pair expression is not a read, including when it matches the binder or an existing binding. `const x = y := 5;` instead has key `y`. Only the value operand performs ordinary lookup: `const x = x := x;` with no accessible outer x must reject. This rule does not make duplicate declarations in the same scope valid.

Both forms have identical constexpr admission, inferred type, immutable component slots, ownership/effects and evaluation count. With `val` or `let`, runtime initializers must execute once in either form; with `const` they must satisfy the same existing constexpr rules. Do not introduce early binding, implicit scalar extraction, additional required allocation, or a special runtime representation for the shorthand. Test each spelling independently with the same typed consumer and observable key/value projections, plus matched rejection cases; do not substitute an inline scalar projection for a stored Pair witness.

The name is fixed at construction, not a permanent key-refinement of the storage slot: a rebindable let may receive a different well-typed Pair, but cannot receive a scalar. Key/value projections are read-only; ordinary ownership and nested referent permissions apply. Permanent key-refined bindings and memory-address pinning are separate features, not implied by :=. Dataflow may retain a proven constant key when safe, but not after an unproved reassignment. No runtime variable-name reflection or required separate heap allocation.

## Grammar and ambiguity

```ebnf
pair_key = IDENT | STRING_LITERAL ;
pair_expr = pair_key, ":=", expression ;
named_pair_binding = ("const" | "val" | "let"), IDENT, ":=", expression, ";" ;
named_arg = IDENT, ("=" | ":"), expression ;
record_field = IDENT, "=", expression ;
```

The lexer emits a single adjacent := token, distinct from : and =. Pair construction is nonassociative, below ordinary arithmetic, comparison and postfix expressions; ungrouped repeated := or mixed :=/=> chains reject. Parentheses can explicitly group nested products. Lambda and match arrows retain existing grammar. Assignment statements use =; no assignment expression or declaration of a variable is introduced by a standalone Pair expression. Inferred binding sugar is recognized only in the declaration grammar; no quoted, member, index or destructuring binder is admitted by this production.

In standalone expression parentheses, a top-level IDENT followed by = or an initial :IDENT capture selects Record grammar, never a Pair. Subsequent items must be identifier-equals fields or :IDENT captures. A top-level := denotes an ordinary expression, so (x := 5) groups a Pair, (x := 5,) is a one-element Tuple, and (x := 5, y := true) is a Tuple of Pairs. (x = 5) is a one-field Record. Mixed Record fields and positional items reject. Quoted "=" keys reject; quoted ":=" keys are valid Pair expressions. Brace Record and Map classification stays unchanged. No expected-type reclassification or implicit Tuple-to-Record conversion.

In call parentheses, IDENT followed by = or : is a named argument, whereas IDENT followed by := is a positional Pair expression. Both named-argument spellings normalize to the same AST; formatter preserves or canonicalizes to = in the new profile, with : accepted for compatibility. Evaluate arguments once in written order, then associate by resolved parameter name; reject unknown or duplicate names and positional arguments after named ones. Existing intrinsic Record.of and Map.of input-kind rules remain in force.

### Latest call-boundary clarification (2026-11-27)

The language owner distinguishes these forms:

```atto
foo(x = 4, y = 8);   // two named arguments
foo((x = 4, y = 8)); // unresolved; do not certify portable semantics
foo((x : 4, y : 8)); // clearer candidate, not yet ratified
foo({x = 4, y = 8}); // one positional anonymous Record
foo(data = {x = 4, y = 8}); // one named Record argument
```

At the immediate call delimiter, identifier-equals selects a named argument. Inside a brace Record, identifier-equals selects a static field, not a Pair, assignment, or named argument at the enclosing call. It does not require an expected type or a binding with that name. The two grouped call forms above remain pending; do not flatten, guess from an overload, or normalize them to braces. A strict new-profile implementation may defer/reject unresolved syntax with a targeted diagnostic pending ratification. This does not revoke separately specified standalone parenthesized Records, explicit capture-only forms, or explicit spread operands. Any earlier general statement that all inner-parenthesized Record spellings are portable call arguments is superseded for the unresolved forms. Evaluate each field once in written order, preserve nested value shape and enforce ordinary ownership. Only explicit spread expands fields. Formatter preserves delimiter boundaries. Cross-reference local binding amendment #307. Guest execution remains independently gated.


```atto
fnc foo(Pair<int> x, int m) { }
foo(x = "x" := 5, m = 3);
foo(x = x := 5, m = 3);
foo(x := 5, 3);
const y := 5;
foo(x = y, m = 3);
foo(x: y, m: 3);
```

Record.of may consume Pairs with statically proven unique valid identifier keys, including name-derived bindings. Pair keys themselves need not be identifiers (e.g. "5" := 42 is valid); Record.of rejects invalid or unknown keys. Map.of may consume compatible string-keyed Pairs under v2. No implicit named-argument spread or Record conversion.

## Inferred Record literals and field capture (v3 extension)

No explicit Record type annotation is needed. Standalone (name = "Alice", age = 42) and an inferred binding const r = (name = "Alice", age = 42); produce the same closed structural Record as a typed declaration. Both quoted and bare identifier := forms inside a comma-separated tuple remain positional Pair values; quoted equals forms reject. A Record expected type cannot change a Tuple into a Record.

A Record field assignment is checked against the field's actual declared/inferred type. Given const name2 := "Alice Wong"; and let mut Record r = (name = "Alice", age = 42);, r.name = name2.value; and r["name"] = name2.value; are equivalent checked writes. Assigning name2 itself to the string field rejects; a Pair-typed field may accept a compatible Pair without unwrapping. A const or otherwise read-only Record cannot be mutated. Static bracket fields, shape preservation, ownership and effects follow the existing Record rules. No key matching, implicit payload extraction or field insertion is introduced by assignment.

### Explicit Record field-capture spelling (accepted)

```ebnf
record_capture = ":", IDENT ;
```

In expression-position brace or parenthesized Record items, {:request_id} and (:request_id) are exactly {request_id: request_id}, a closed one-field Record, not a Pair, Map or nominal Struct. The field label uses the lexical identifier spelling; its value is obtained by ordinary scoped identifier resolution, evaluated once, with standard ownership and effect checking. No runtime reflection, name lookup by string, or implicit move. The capture must resolve an accessible value binding; unresolved names, member paths, arbitrary expressions and reserved labels reject. A capture may coexist with identifier-colon fields and other captures, e.g. {:request_id, :status, duration: elapsed_ms}; the same duplicate-field and delimiter rules apply. A capture makes the brace literal a Record; mixing with quoted or arrow Map items rejects regardless of expected type. Formatting preserves the capture form or expands it to an equivalent explicit field.

```atto
val request_id = generate_uuid();
const status = 200;
const elapsed_ms = 45;
logger.info("Request completed", {:request_id}, {:status}, {:elapsed_ms});
logger.info("Request completed", {:request_id, :status, :elapsed_ms});
```

These logging calls require a logger API that explicitly accepts structured Records; no implicit call argument expansion or logging API change is claimed here. Runtime UUID generation uses val rather than const unless constexpr is established. Pair-based logging likewise requires a compatible Pair overload. The capture syntax is accepted; it does not imply runtime reflection. Explicit Struct capture construction is specified below.

## Static call spread and positional apply (approved extension, revised 2026-11-27)

Owner decision superseding the former all-Pair Tuple exception: Tuple is always positional; Record alone spreads by field name. Neither spread implicitly unwraps a Pair.

Call argument grammar adds a distinct spread node: `call_arg = named_arg | "...", expression | expression ;`. The adjacent ellipsis is recognized only in the existing call-argument context; this extension does not add general collection spread, variadic parameter declarations or reflection.

```atto
fnc foo(string name, int age, bool active) { }
const r = (name = "Alice", age = 42, active = true);
const t = (active := true, name := "Alice", age := 42);
foo(...r);
foo(...Record.of(active := true, name := "Alice", age := 42)); // explicit Record conversion
// foo(...t) rejects: Pair elements are not scalar parameters.
foo(...("Alice", 42, true));
foo(...{:name, :age}, active = true); // with accessible name and age bindings
fnc bar(Pair<string> x, Pair<int> y) { }
const pairs = (name := "Alice", age := 42);
bar(...pairs);     // positional, whole Pair values
bar.apply(pairs);  // same positional binding
```

Classification is based on the resolved operand shape, before overload selection, never on the target's willingness to accept a particular interpretation:
- Closed structural Record: named arguments, preserving its proven field names and types.
- Every fixed Tuple: positional arguments in index order, preserving each complete element, including nominal Pair values. Empty Tuple contributes zero arguments. Pair keys are never inspected, validated as parameter names, or used to unwrap payloads.
- Open Record without a proven closed shape, dynamic Array/List (including arrays of Pair), Map, Entry, scalar, and unresolved shapes reject. A generic instantiation may qualify only after the fixed shape and, for Records only, static field-name proofs succeed.

`fnc.apply(tuple)` remains strictly positional, even for an all-Pair tuple. It passes actual Pair objects without key inspection or payload extraction. `.call(...)` and ordinary invocation use the resolved callable's normal argument rules; apply is not a route around ownership, effect, arity or visibility checks. Function values must retain trustworthy parameter names to admit named spread; otherwise reject rather than invent names.

Resolve all static spread slots, explicit labels, duplicates, unknown names, missing required parameters and type compatibility using ordinary call rules, including defaulted parameters and overload ambiguity. Positional arguments/spreads may precede named ones, not follow them; a zero-element spread contributes no slots and does not reset the phase. Duplicate slot assignment from any source rejects (including positional followed by named targeting that slot). A named spread can be followed by another named spread or explicit named argument. No last-wins behavior. Defaults follow the existing call semantics; spread introduces no extra evaluation of defaults.

Lower to an ordered argument evaluation plan, then to the resolved ABI slot order. Evaluate the receiver/callable and each written argument or spread operand once, in lexical order. Evaluate a Record initializer or Tuple element expression once in its original construction order; projecting an already-materialized aggregate never reruns those expressions. Canonical Record layout order is not evaluation order. Materialize temporaries or proven equivalent SSA values; map whole-element/whole-field projections to parameter slots without reevaluation. A failing evaluation prevents later operands and callee execution and cleans already-owned temporaries. Reject illegal partial moves, repeated consumption, loan escapes, conflicting borrows and any spread that would need implicit copy/transfer beyond normal call rules. Do not invent an allocation or drop order observable to the program.

No Tuple key proof exists or is needed: Tuple elements are positional, regardless of nominal element types, duplicate Pair keys, arbitrary strings or runtime key values. Record fields alone supply names for named spread; never implicitly convert a Tuple to a Record. Bound aggregate arity and recursion by existing resource limits. Unsupported lowering must fail without guest artifacts. Formatter must preserve spread and .apply() syntax and parenthesis/tuple/Record classification.

### Conformance and implementation order

First implement a shared call-planning contract, typed operand classification and diagnostic negatives; then actual parser + typed IR, ordered lowering and compiled guests for each backend. Cover nonliteral argument effects in reverse parameter order, prebuilt tuples and Records, empty and mixed tuples, explicit/default/duplicate slots, arbitrary/dynamic/duplicate Pair keys in positional tuples, unknown Record field names, generic instantiations, .apply preservation, and no-artifact ownership failures. Host/reference checks are not evidence of guest execution.

## Owner-directed call-pun refinement (2026-12-13)

The [Pair-key named argument amendment](pair-key-named-pun-v1.md) supersedes the earlier immediate-call prohibition only for explicit `:identifier` call items. For an authenticated nominal Pair, the statically proved Pair key binds the formal and its checked payload is supplied; a non-Pair pun retains its lexical name and whole value. Ordinary positional arguments, explicitly labelled whole values, Record captures and Tuple/apply/spread behavior are unchanged. Canonical explicit runtime labels use colon; equals is compatibility input only where previously admitted. The formatter must not collapse `x: x` to `:x` without a non-Pair proof. This is a typed resolution rule, not general Pair extraction.

## Intrinsic read-only key and value projections (accepted)

The canonical property names are `key` and `value` for both nominal association types. For a resolved Pair<V>, .key has type string and .value has type V; for a resolved Entry<K,V>, .key has type K and .value has type V. The compiler must resolve the authenticated nominal receiver before lowering the projection; unrelated user-defined members follow ordinary member rules. This supersedes the old Pair first/second terminology in the contextual arrow contract. Neither get_key() nor get_value() is a required intrinsic; legacy APIs, if any, are separate compatibility work. The formatter must not rewrite properties into method calls.

```atto
const x := 5;
const int n = x.value;
const string label = x.key;
const e = 5 => "hello";
const int k = e.key;
const string s = e.value;
const foo = |int x| -> stdio.println(x);
foo(x.value); // valid
// foo(x);    // E_TYPE: Pair<int> is not int
```

The projection evaluates the receiver exactly once, preserves checked effects, and denotes a read-only component place with normal static ownership and lifetime information. Copy-safe payload reads may produce a copy; non-Copy payload reads do not implicitly clone, move, extend loans or acquire mutable access. Explicit transfer/borrowing is subject to existing component-place rules; if unsupported, reject before guest emission. No direct assignment, compound assignment or mutable loan replacing either slot, even through a mut binding. Rebinding an eligible let to a new Pair remains distinct. Read-only slots do not imply deep freezing of nested referents; applicable ownership and referent permissions govern nested access. An erased existential Pair has an existential payload, not an implicitly inferred concrete V; require checked narrowing under the existing type system.

No implicit extraction of .key or .value during assignment, return, arithmetic, comparison with a scalar, normal argument passing, generic inference, overload resolution, or positional .apply(). A function accepting Pair<int> receives the Pair intact. A Record field of Pair type likewise stores the whole Pair; a scalar field requires the explicit compatible projection. Named calls such as foo(x = p) do not extract a payload. Record spread binds whole field values by field name; it does not extract a Pair payload from a field. Tuple spread preserves each entire element. Record.of and Map.of consume association components only through their own checked explicit constructor contracts. No extra allocation or runtime reflection is required for ordinary projections.

Test literal, factory, name-derived binding and already-materialized receiver equivalence; concrete static key/value types, both nominal kinds, receiver effects once, immutable slot negatives, explicit scalar argument versus direct Pair mismatch, preservation of Pair arguments, .apply versus positional Tuple spread and named Record spread, shadowed nominal types, moved and borrowed receivers, and constexpr projections. No backend may claim support without actual typed checking and executed guest cases.

## Record and Struct lexical capture constructors (accepted extension)

```atto
const name = "Alice";
const age = 42;
const z = {:name, :age};
const s = struct{:name, :age};
```

z is a closed structural Record with fields name:string and age:int, equivalent to {name:name, age:age} and (name=name, age=age). s is an explicitly requested anonymous Struct value with the same fields and fixed declaration-order layout, not a Record or Map. The explicit struct prefix selects anonymous Struct construction even without an expected type. For the initial profile, each anonymous Struct construction site has a stable compiler-generated nominal identity within its enclosing module/generic instantiation, reused on repeated execution, never selected by shape or expected nominal type. This identity choice is a proposed implementation detail, not a claim of an existing ABI. Named Structs retain their declared nominal identity. No implicit Record/Struct conversion, name lookup by runtime string, or dynamic type creation.

```atto
define struct Person as
    string name;
    int age;
end
const name = "Alice";
const age = 42;
const Person p = Person{:name, :age};
const s = struct{:name, age: age};
```

An explicit nominal constructor T{...} may use capture items subject to its declared required fields, visibility, defaults, types and ownership checks. Capture syntax expands to the corresponding ordinary named initializer before type checking; it does not relax nominal initialization. Existing infer struct{...} retains its separate contextual nominal-constructor semantics; it may also use capture items where that constructor is supported. Do not silently select a visible nominal type for bare struct{...}. Dot access is permitted for admitted fields; existing Struct prohibition on string bracket indexing remains. A closed Record retains its existing static literal indexing rule.

Capture items use only a lexical identifier after colon, preserve the original span, read the accessible binding exactly once in source order, and preserve type and normal Copy/borrow/move rules. No implicit deep copy or move. Mix explicit identifier-colon fields and captures; duplicate labels, unresolved names, inaccessible or reserved names, member paths and computed keys reject. Map entries are invalid in Struct initializers. Const still requires compile-time evaluability; use val for runtime reads. Unsupported anonymous fixed-layout representation must reject without guest artifacts, not fall back to Record or class.

### Parenthesized capture and direct aggregate arguments (v3)

```atto
const name = "Alice";
const age = 42;
const z = {foo: 5, :name, :age};
const r = (:name, :age);
const q = (foo = 5, :name, :age);
logger.info("request info:", {:name, :age});
logger.info("request info:", (:name, :age));
logger.info("request info:", struct{:name, :age});
```

A capture item selects a Record in expression parentheses, not Tuple. Parenthesized Record items may mix identifier-equals fields and :IDENT captures in either order. Brace Record items may mix identifier-colon fields and :IDENT captures in either order. Both use identical structural shape, duplicate-label checks, source-order evaluation, ownership, and type inference. (:name) and (:name,) both construct one-field Records; () remains empty Tuple. (name) groups the binding; (name,) is a positional Tuple; (name := name, age := age) is a Tuple of Pairs. Mixed Record/positional items reject. The outer parentheses of a call are argument delimiters, not Record construction; f(:name,:age) is not a shorthand for f((:name,:age)) or named arguments. Explicit inner parentheses select a single positional Record value, equivalent to f({:name,:age}); no expected type or implicit spreading is required. This applies to all callable expressions and methods accepting the respective aggregate. Anonymous aggregate arguments must preserve lifetime, evaluation order, and ordinary type/ownership checks. Struct prefix selects an anonymous Struct, never a Record; its logger overload must explicitly admit Structs. Both Record logging spellings must produce the same typed event with a compatible logger implementation. No automatic Struct-to-Record coercion. Formatter preserves inner parentheses and capture tokens. Direct aggregate argument lowering remains a separate guest execution gate from local-binding lowering.

### Structured logging acceptance target

```atto
val request_id = generate_uuid();
const status = 200;
const elapsed_ms = 45;
logger.info("Request completed", {:request_id}, {:status}, {:elapsed_ms});
logger.info("Request completed", {:request_id, :status, :elapsed_ms});
```

The structured logger API should admit one or more explicit Record field bundles, preserving their typed field names and values, and retain existing Pair-based overloads. Passing a bundle is not named-call spread; the logger receives actual Record values. For a deterministic logging profile, reject duplicate field names across bundles rather than silently overwriting; test the decoded event, not just successful compilation or formatted text. Do not implicitly stringify structured values or invoke arbitrary getters to derive field names. Runtime UUID must be evaluated only once. Tests may use a deterministic UUID provider and capturing sink to prove names, values, types and event count; actual backend logging support must be independently verified. Struct logging, if supported, requires explicit API admission and is not an implicit Struct-to-Record conversion.

## Verification

Each backend and formatter must implement the distinct PairExpr, EntryExpr, named-argument and Record nodes; name-derived declaration lowers to ordinary typed binding and Pair construction, preserving source spans. Test exact-key equivalence, lexical shadowing, once-only RHS evaluation, const rejection of non-constexpr values, type mismatch, immutable binding rejection, let rebind and key dataflow, nested groups, constructor shape, mixed syntax, wrong arity, formatter round trips and compiled guest execution. Preserve existing allocation, ownership, cleanup, actor isolation and no-artifact-on-rejection rules. Heterogeneous Pair representation and runtime support are independently gated; no parser or host model is executable parity evidence.

### Implementation checkpoint (2026-11-27)

- Rust call planner and equals named argument parser: [atto-source.rs #754](https://github.com/atto-lang/atto-source.rs/pull/754), exact head 62a2d76648564bd29ccd2a80069c110f1a79425e. Source spread remains explicitly gated.
- Rust lexical Record capture: [atto-source.rs #755](https://github.com/atto-lang/atto-source.rs/pull/755), exact head feda28ba34c1f8f6d49eb45afcc9590c1a48626a. Parser emits ordinary scoped Var fields; typed closed Record lowering inherited from #287. Tests target val aggregates, not constexpr Record allocation, which is still rejected by the parent. Guest tests queued, NOT_EXECUTED.
- Formatter [atto-format #101](https://github.com/atto-lang/atto-format/pull/101), exact head 224445db1099de0a0dbe2b34594c196034ea37d3. Adds := continuation recognition and syntax-preservation/idempotence tests; queued, NOT_EXECUTED.
- Outstanding: constexpr Record and Pair aggregate representation, anonymous/declared Struct capture lowering, canonical Pair projections and no implicit scalar conversion, typed spread and ordered IR temporaries, structured logger overload with real event sink, independent backend execution. No compiler parity claim. All PRs remain draft.

### Follow-up parity checkpoint (2026-11-27)

- [Rust #755](https://github.com/atto-lang/atto-source.rs/pull/755), head f37a84ba5d48037bb5a0ee2fc9d96ab17cb75135: parenthesized captures and direct Record argument AST; typed literal preflight now resolves previously declared scalar bindings within the same statement list. Ordinary checker remains authoritative for initialization and ownership; nested enclosing-scope capture, const Record guest allocation and anonymous aggregate ABI are not certified.
- [LLVM #1069](https://github.com/atto-lang/atto-source.llvm/pull/1069), head ce77bb315ad88dc7c3c07813fc579949e28df088: bounded inline native scalar Pair.value projection; legacy .second remains accepted in that existing compatibility profile. Pair binding and full key/owned representation pending.
- [JS #284](https://github.com/atto-lang/atto-source.js/pull/284), head 8d7a76f3c00ee2e49f503d4bd21ebc57f27e9e0e: restricted local compile-time scalar Record/Struct captures with integer projections. No escaping aggregate identity/ABI, arbitrary runtime captures, logging or direct aggregate call arguments yet.
- [Formatter #101](https://github.com/atto-lang/atto-format/pull/101), head f9b21ed4dc2092030f3c69e06868ec3f64494ebe: dedicated focused and full library CI added. Previous head's unrelated regression jobs passed but did not run the new focused test module.
- Registry: 117 vectors, 61 accept and 56 reject, unique IDs; 10 structural inventory checks passed. These are not guest execution. All current focused compiler tests remain unverified. No source transferred to an unapproved private CI destination; source-owned CI remains queued or in progress.
