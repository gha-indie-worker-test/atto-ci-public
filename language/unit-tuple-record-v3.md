# Unit, contextual tuple and record literals — v3

Status: owner-directed language target (2026-11-28); compiler and guest execution NOT_EXECUTED. This amendment supersedes the contradictory literal classification rules in [inline collections v1](inline-collection-literals-v1.md), [aggregate constructor v2](entry-expression-and-record-literals-v1.md) and the singleton literal rules in [tuple destructuring](tuple-destructuring-v1.md). It does not alter unrelated Map, Pair, nominal Struct, sequence or ownership rules; the dotted callable amendment below specifies the new function-type and Entry-type disambiguation.

## Anonymous expressions

| Source | Result |
| --- | --- |
| `()` | Unit |
| `(.)` | explicit Unit |
| `(||)` | zero-element Tuple |
| `(|5|)` | singleton Tuple |
| `(|5, "hi"|)` | two-element Tuple |
| `(5)` | grouped integer |
| `{}` | empty `Map<String, Any>` (anonymous default) |
| `.{}` | explicit zero-field Record |
| `.()` | explicit zero-element Tuple |
| `.(.)` | singleton `Tuple[Unit]` |
| `{||}` | explicit zero-field Record |
| `{|foo=5|}` | explicit Record with field foo |
| `{|"foo"=5|}` | explicit Record with quoted static field foo |
| `[]` | empty Array literal; unresolved element type needs context for operations requiring it |
| `(> 5, 6)` | sequence returning 6 |
| `(foo=5)` | Record with field foo |
| `("foo"=5)` | equivalent static Record field spelling |

Unit has one value, is distinct from void, Never, None, the empty Tuple and empty Record, and has zero payload. It is immutable and trivially copyable. Implementations may erase physical storage but MUST preserve type, generic, optional-presence, call arity and message semantics. An explicit Unit literal never becomes another aggregate through contextual inference. No wire-format change is admitted by this amendment.

A complete call argument consisting of a single period is shorthand for explicit Unit: `f(.)` and `f((.))` pass one argument; `f()` passes none; `f(5, ., 6)` passes three. A complete element of an explicitly marked tuple list may also be a bare period, as in `.(.)`, `.(., .)` or `(| . |)`. It means Unit, not an omitted element; outside those two list contexts bare period is not an expression. Member access, range/spread tokens, decimal lexing and existing call-label syntax remain unchanged. No omitted argument is introduced.

## Contextual tuple construction

An independently resolved expected Tuple shape permits parenthesis, bracket, paired-bar, or explicit tuple delimiters, including redundant outer grouping:
```atto
pub fnc foo(): Tuple[int, string] {
    return (5, "hi");
}
pub fnc bar(): Tuple[int, string] {
    return [5, "hi"];
}
pub fnc baz(): Tuple[int, string] {
    return |5, "hi"|;
}
pub fnc qux(): Tuple[int, string] {
    return (|5, "hi"|);
}
pub fnc grouped(): Tuple[int, string] {
    return ([5, "hi"]);
}
```

Expected type may originate from a declared return, typed initializer, resolved parameter or a known nested element type. Check exact arity and each element independently. Lower all spellings to the same typed tuple operation, evaluating source expressions once in order; never allocate an intermediary Array or silently convert an existing Array value into a Tuple. Anonymous tuple literals require `(|...|)` or the explicit dot alias `.(...)`. In particular `(a,b)` and `(a,)` alone no longer infer Tuple. Existing explicitly typed factories remain valid.

For singleton shorthand, preserve an already well-typed tuple expression inside ordinary grouping rather than wrapping it again; use explicit delimiters to force wrapping. If both interpretations remain viable with different semantics, reject and request explicit delimiters. Do not let a speculative overload candidate alone choose a literal kind; if ordinary overload resolution does not give a unique interpretation, diagnose ambiguity. These precedence safeguards are implementation choices subject to owner review.

In definitive empty Tuple context `()`, `[]`, `||`, and `(||)` may all construct an empty tuple. In definitive empty Record context `()`, `{}` and `{||}` may construct an empty Record. A bare `Map` annotation and anonymous `{}` select `Map<String, Any>`; an independently resolved `Map<K,V>` expectation selects exactly K and V, with no inference from missing entries. Bare `{}` in a definitive Record context selects an empty Record. No other explicit kind can be overridden. An outer open Record annotation provides no expected tuple, record or map type for an arbitrary nested field: `{| nested = {} |}` contains a Map, not a Record. A known nested Record expectation may select an empty Record. In all cases `(.)` and argument `.` are explicitly Unit.

## Parenthesized records

The already accepted identifier-equals form `(foo=5)` constructs a Record, not assignment to the local foo. The owner-approved quoted-label extension permits a decoded string literal label on the left of a single equals token, `("foo"=5)`, using the same static identifier and reserved-name validation as Record.of(Pair.of(...)). Identifiers are literal field labels, not evaluated bindings. Reject dynamic keys, invalid/reserved identifiers and duplicate decoded names before emission. Computed keys are restricted to the explicit constructors and constexpr rules specified below. Do not change quoted-colon Map semantics in braces. Preserve existing Record.of and brace records; the new explicit leading colon/comma Record constructor is specified below.

A field list is recognized only in expression-primary position at its own delimiter depth, never in the surrounding function-call argument list. `f(foo=5)` is a named call under the current call-label contract; proposed grouped `f((foo=5))` passes one positional Record, and `f(("foo"=5))` similarly if the quoted extension is accepted. Neither `==` nor nested equals trigger outer record classification. Mixed positional and named record items reject. Evaluate values exactly once in source order; do not mutate existing bindings. The quoted-key extension is owner-approved (2026-11-28); the parenthesized grouped-call boundary remains a proposal. The explicit brace-bar form below avoids that unresolved boundary.

## Explicit Record delimiters (owner-approved 2026-11-28)

`{| ... |}` is an explicit structural Record literal, independent of any expected type. It must never become a Map, Tuple, block or nominal Struct. `{||}` and the multiline empty form are the same zero-field Record; ordinary anonymous `{}` remains valid but now defaults to Map, not Record. A typed Map or nominal Struct expectation cannot override the explicit Record kind.

```atto
const Record r = {|
    
|};
const a = {|foo: 5|};
const b = {|foo=5|};
const c = {|"foo"=5|};
const nested = {|
    signal = (.),
    coordinates = (|10,20|),
    metadata = {|active=true, count=5|},
    empty = {||}
|};
```

The three one-field forms above have the same structural shape and value. Explicit braces admit identifier colon/equals and quoted static equals labels, with exact string identity and the general key domain specified below. Compile-time computed labels follow the explicit constexpr-key rules below. No dynamic Entry arrow or ordinary quoted-colon Map entry is admitted. Existing checked Record capture/spread rules are preserved; no implicit object reflection. Evaluate field expressions once left-to-right. A complete literal can be passed as one positional argument, e.g. `f({|foo=5|})`, without being reinterpreted as named arguments.

Explicit destructuring uses `const {|name,count|} as r = source;` and `const (|x,y|) as t = source;`. These use the existing record name and tuple position projection rules, not a different value representation; the RHS must match the explicit kind. Preserve root alias ownership and all binding/constexpr restrictions. Neither empty pattern admits a nonempty source under the existing exact-empty capture rules. Whitespace and newlines inside the delimiter pair do not change classification. Preserve the explicit marker in formatter output and never treat its closing bar as a lambda or logical OR. Nested forms inherit expected member types only where proven.

### Mixed empty aggregates and recursive context

The following complete literal is an owner-confirmed regression witness. Commas separate fields, including when trailing line comments are present; this does not change the separately specified inline Pair newline rule.

```atto
const r = {|
    a = {},      // Map<String, Any>
    b = .{},     // empty Record
    c = {||},    // empty Record
    d = .(),     // empty Tuple
    e = .(.),    // singleton Tuple[Unit]
    f = (||)     // empty Tuple
|};
```

Fields b/c and d/f have equal structural type identity respectively. Field e retains arity one, and a remains a Map. An independent structural member expectation may select the empty kind recursively: in a known empty Record member, both `()` and `{}` construct Record; in a known empty Tuple member, `()` and `[]` construct Tuple. A known Unit member accepts `()` and `(.)`. An open Record without known fields cannot supply these expectations. Never reinterpret explicit `.()`, `(.)`, `(||)`, `.{ }` (empty interior) or `{||}` to satisfy a different shape; an absent member is not a Unit slot. This recursive rule does not imply a physical aggregate ABI or relaxed ownership.

## Destructuring and ownership

`const (a,b) as t = foo();` binds both elements and the whole tuple when its initializer is known to have tuple shape, subject to the existing const/constexpr eligibility rules (runtime non-rebindable binding uses val under v1). The new user example establishes tuple interpretation; it does not silently waive unrelated const requirements. Extend equivalent delimiters to patterns only with definite tuple shape; explicit tuple pattern is `(|a,b|)`. Preserve existing binding kinds, exact arity, once-only RHS evaluation, single root anchor, checked projection loans and partial moves. Never fabricate a second owner or clone a tuple to satisfy an alias. Nested contextual inference uses only statically proven member expectations.

## Dot-prefix explicit aggregate aliases (owner-approved 2026-11-28)

The preferred explicit forms remain `(|...|)` and `{|...|}`. The alternative `.(...)` is always Tuple and `.{...}` always structural Record in expression-primary or binding-pattern position. They are aliases of the same typed operations, not new types or implicit conversions. `.()` and `.(5)` are zero- and one-element Tuple; `.{}` is zero-field Record; `.{foo=5}` and `.{"foo"=5}` are static Records. Neither expected Map nor nominal Struct type changes the explicit kind.

The period must be immediately adjacent to the opening delimiter. No preceding space is required. `=.(5,6)` is legal; `. (5,6)`, `. /*comment*/ {}` and a newline between period and opener are not. Recognize only at primary/pattern entry; do not consume a postfix dot following a receiver as a new aggregate. Preserve member access, decimal literals, ranges, spreads, pipelines and ordinary function/Unit argument punctuation. If a backend already assigns another meaning to contiguous dot-opener in the same grammar position, report the collision rather than silently reinterpret it.

```atto
const r = {|
    signal = (.),
    coordinates = .(20,22),
    metadata = .{active=true,count=5},
    empty = .{}
|};
const .(x,y) as t = tuple_source;
const .{name,count} as root = record_source;
f(.);     // one Unit argument
f(.());   // one empty Tuple argument
f(.{});   // one empty Record argument
f();      // zero arguments
```

The dot form uses ordinary matching parentheses/braces (no required closing bar). `.(.)`, `.((.))`, `(| . |)` and `(| (.) |)` are equivalent singleton Tuple[Unit]; `.(., .)` has two Unit slots. Zero-sized storage never erases arity or nominal kind. Bare `.` is not admitted in a Record field value or anonymous array element; use `(.)`. A bare period in a contextual unmarked tuple list is not introduced by this amendment. It accepts the same named-field and positional-item rules, nesting and checked capture semantics as the preferred form. A dot record never accepts an Entry arrow or a quoted-colon Map item. The dot shorthand does not waive existing constexpr, type, ownership or effect requirements. Formatter must preserve both explicit styles and the dot/opener adjacency, without changing token identity or introducing/removing parentheses. No claim of backend admission until verified.

## Parser and formatter

Recognize the complete explicit tuple and Record delimiters, including the adjacent logical-OR token in `(||)` and `{||}`, only in the proper primary/pattern position. Preserve ordinary logical OR, lambda bars, grouped lambdas, call delimiters, comparisons, pipelines, and `(> ...)` sequences. A grouped lambda such as `(|x| -> x)` is not a tuple; a tuple containing a lambda needs its own tuple delimiters. The existing empty-sequence validity rule is outside this change. No new sequence or comma operator is introduced. Preserve explicit `(.)` where it communicates intent; shortening `f((.))` to `f(.)` is valid only on proven Unit argument ASTs. Formatter changes must round-trip shape and static type, not reclassify text by punctuation alone.

## Restricted formal safety argument

See [nested Record fragment safety](nested-record-fragment-safety.md) for the independent relational grammar checker, bounded reference typing checks, structural-induction argument and actual JS differential evidence. This is a scoped argument, not a proof of the complete Atto parser, runtime or cross-backend implementation.

See also [recursive aggregates, Pair labels and callable arity](aggregate-pair-callable-safety.md) for the owner-requested same-name Pair formatter rule, proposed callable encoding, exact solver model and execution boundaries.

## Evidence and migration

This is a breaking anonymous-literal edition change, not a claim that a parser or backend accepts it today. Migrate legacy anonymous empty Record `{}` to `{||}` or `.{}` only with old typed AST evidence. Migrate legacy anonymous tuples `()`, `(x,)`, `(x,y)` to `(||)`, `(|x|)`, `(|x,y|)` only with old typed AST evidence; never rewrite calls, grouping or patterns blindly. Maintain explicit compatibility edition boundaries where present. The shared [target vectors](../conformance/unit-tuple-record-v3.json) distinguish required examples, the remaining proposed grouped-call extension and negative controls. Run independent parser, typing, formatter, ownership and compiled-guest positive/negative tests on every backend; zero-step CI and host-only tests cannot establish support.

## Dotted callable types and Entry disambiguation (owner-approved 2026-11-28)

The postfix dot, not the choice of delimiter, marks a function-type parameter list when followed by a function arrow. All four forms are equally valid and have identical structural type identity:

```atto
type F1 = |int|. => int;
type F2 = (int). => int;
type F3 = (int). -> int;
type F4 = |int|. -> int;
```

The rule applies to named aliases and anonymous type positions, not just alias RHSs. Preserve existing alias declaration rules. Types are never runtime values: a dotted callable type in an initializer expression is rejected, not reified or reinterpreted as an Entry or lambda. Neither the dotted delimiter nor either arrow changes effects, ownership, calling convention, parameter count or generic identity. A dot preceding an aggregate opener still has its independently specified prefix meaning.

```ebnf
dotted_callable_type = [generic_binder], parameter_types, ".", function_arrow, type_expression ;
parameter_types = "(", [type_list], ")" | "|", [type_list], "|" ;
function_arrow = "=>" | "->" ;
type_list = type_expression, {",", type_expression} ;
```

This is a contextual type production; resolve balanced delimiters and nested type productions before consuming the single postfix period and arrow. Accept whitespace around the arrow and between tokens, including `|int|.=>int`; preserve the single dot and do not split range/spread or decimal tokens. A zero-parameter `||. => int` admits the paired-bar token only at this type-production boundary, not in ordinary boolean expressions. Apply existing recursion and size limits; do not use type-name capitalization or speculative symbol lookup to choose between Entry and function syntax.

```atto
type A = (int, bool). => String;      // two parameters
type B = ((|int, bool|)). => String;  // one tuple parameter
type C = |int|. -> (|int, bool|);     // returns a two-element Tuple
type D = |int|. -> (|int|);           // returns a singleton Tuple
type E = (). -> Unit;                 // zero parameters, Unit result
type F = ||. => (||);                 // zero parameters, empty Tuple result
type G = (Unit). => int;               // one Unit parameter
type H = (Tuple[]). => int;            // one empty Tuple parameter
type Mapper<T,R> = |T|. -> R;
type Identity = <T>|T|. => T;         // callable-owned generic binder
type Higher = |int|. -> (|bool|. => int);
```

A generic alias's type parameters are scoped to the alias; an independently polymorphic callable's binder is scoped to that signature, subject to the existing generic binder and constraint rules. No implicit packing, unpacking, erased arity, dynamic dispatch or runtime type reification is introduced. Explicit tuple delimiters in the examples preserve arity; contextual tuple type spellings remain governed by the aggregate type grammar.

In type context, `(K => V)` is anonymous spelling of nominal `Entry<K,V>`, not a callable. Parenthesize compound Entry types at callable parameter/result boundaries for readability. The dotted callable consumes its complete return type, including nested Entry/tuple/callable types; ambiguous chains of two undotted Entry arrows require explicit grouping.

```atto
type Swap<K,V> = |(K => V)|. => (V => K);
type Swap2<K,V> = (Entry<K,V>). -> Entry<V,K>;
type PairFactory<K,V> = |K,V|. -> (K => V);
type TupleFactory<K,V> = |K,V|. => (|(K => V),(V => K)|);
type CallbackEntry<K,V> = (K => (|V|. -> K));
```

In value contexts, `key => value` constructs Entry using ordinary expression operands; quoted identifiers are string keys, unquoted identifiers resolve as values (unknown names reject), and array/tuple/call expressions can be keys subject to their normal typing/ownership rules. Entry admission alone does not establish eligibility as a hash Map key. `|k,v| -> k => v` is an ordinary lambda returning an Entry, and `{|...|}`, `.(...)`, `(.)`, explicit tuple delimiters, calls and member access retain their own existing rules.

Compatibility/formatting decisions: dotted forms are the guaranteed new syntax. Whether to keep old undotted callable spellings as contextual shorthand or via an explicit compatibility edition is not yet settled. In the new explicit profile `(K) => V` denotes Entry, not Callable; never silently reinterpret a previously callable typed AST as Entry on migration. Preserve all four dotted spellings in formatter round-trips as an initial conservative policy; a single canonical spelling is not required by the owner decision. Parentheses around anonymous Entry types are recommended, not a new runtime representation. Generic and aggregate implementation completeness is independently gated.

See the [135 target vectors](../conformance/dotted-callable-types-v1.json). They specify syntax/typing targets and negative controls, not execution receipts. Cross-backend support requires exact-head parser, type identity, formatter and positive/negative compiled guest results, including rejection of a dotted type in value context and correct preservation of Entry and tuple semantics.

## Slim and fat Entry arrows; callable and tuple precedence (owner-approved 2026-11-28)

In value-expression position, both `key -> value` and `key => value` construct the same nominal Entry<K,V>. Either arrow is legal in Map literals, including a mixture in the same literal. A bare identifier is a value reference, never an implicit string key; quoted keys remain strings. Both operands are ordinary value expressions evaluated once, key first. No change to existing const/constexpr, ownership, duplicate-key, stable hash/equality or Map admission rules. In particular an Entry can contain a key that is not eligible for insertion into a Map. An explicit Record never becomes a Map merely because an Entry arrow occurs inside it.

```atto
const Map m = {5 -> 3, 4 => 3,};
const a = 5 -> 3;
const b = (5) -> 3;
const c = (m) -> 3;
const d = (|1,2,3|) -> 5;
const e = 50.0 -> 3;
```

The operators share precedence and are nonassociative at a single expression level. Nested Entries need explicit grouping: `1 -> (2 => 3)` and `(1 -> 2) => 3` are distinct; `1 -> 2 => 3`, `1 => 2 -> 3`, and repeated same-arrow chains reject. Existing control-arm, signature, pattern and lambda productions own their structural arrows before parsing their body; use explicit bounded expression-parser stop conditions, never a global token rewrite. For example `|k,v| -> k -> v` is a lambda returning an Entry, and `(|k,v| -> k => v)` groups a lambda. Type-context anonymous Entry spelling remains `K => V`; this amendment does not add undotted slim-arrow Entry types.

### Wrapped lambda headers versus explicit tuple values

- `|m,v| -> 3` is a two-parameter lambda, `|m| -> 3` is a one-parameter lambda, and `|| -> 3` is a zero-parameter lambda. A complete lambda can be grouped: `(|m,v| -> 3)`.
- `(|m,v|) -> 3` and `(|m,v|) => 3` are Entries with a tuple key; `(|m|)` and `(||)` remain singleton and empty tuple keys. `.(m,v)` retains its explicit tuple meaning. Unknown value references reject; never retry as a lambda based on symbol resolution or expected type.
- The sole wrapped-header exception is an unmistakable typed parameter declaration at the top-level parameter-list depth: `(|int v|) -> 3`, `(|v: int|) -> 3` and `(|int m,v: int|) -> 3` are typed lambdas. Recognize declaration grammar, not arbitrary adjacent tokens or a colon in a nested expression. Preserve ordinary typed-parameter validation; an identifier resolving only to a value cannot serve as a parameter type. No fallback to tuple or Entry after a malformed declaration.
- `(|int v|) => 3` and `(|v: int|) => 3` reject: fat arrow cannot introduce a lambda and typed declarations are not tuple value operands. Bare unwrapped fat arrow is not a lambda introducer.
- `(|int v|). => 3` rejects, not an Entry. The postfix single dot followed by either arrow is reserved for the function-type production; it cannot introduce a runtime value, even with an invalid header. No fallback on failure.

### Numeric literal guard

`50.0` is a numeric token; in `(50). => int` the closing parenthesis separates the integer token from the marker dot. Numeric values are valid Entry keys without the marker. Raw numeric literal parameter types are rejected in dotted signatures for now, e.g. `type F = (50). => int;`, `type F = (50.0). => int;` and `type F = |50|. -> int;`. This does not remove named literal types: `denote type Fifty = 50; type F = (Fifty). => int;` is a target when the backend admits literal types. Dotted signatures in value context reject irrespective of their contents. Type aliases are never runtime values.

### Evidence and formatting

Formatter round trips must preserve the chosen arrow, wrapped typed-header distinction, explicit tuple delimiters and structural arrow ownership. Do not introduce or remove a dot, move a lambda arrow across a closing parenthesis, or change grouped Entry associativity. The updated [135 target vectors](../conformance/dotted-callable-types-v1.json) cover the original dotted syntax, 47 slim-arrow and related cases, and 30 Fnc constructor cases. These are contract targets, not compiler execution receipts. Require exact-head parser/type/formatter tests and actual positive/negative guest evidence for every supported backend.

## Fnc return and parameter-tuple type constructor (owner-approved 2026-11-28)

`Fnc<R, P>` is another spelling of the structural callable type: first generic argument R is the result type; second argument P is a parameter tuple, not a single runtime tuple argument. Its outer tuple context is definitive. Ordinary parentheses, explicit parenthesis-bar and dot-prefix tuple delimiters are equivalent in that second argument. Preserve ordered parameter arity and exact component types; do not flatten an inner tuple parameter or unpack a tuple argument automatically.

```atto
type A = Fnc<int, (int)>;
type B = Fnc<int, (|int|)>;
type C = Fnc<int, .(int)>;
type D = (int). -> int;
type E = |int|. => int;

type Scalar = Fnc<(int), (int)>;          // grouped scalar result
type Single = Fnc<(|int|), (int)>;        // singleton Tuple result
type Single2 = Fnc<.(int), (int)>;        // same as Single
type Two = Fnc<(|int,bool|), (int)>;      // two-slot Tuple result
type Binary = Fnc<int, (int,bool)>;       // two independent parameters
type Unary = Fnc<int, ((|int,bool|))>;    // one Tuple parameter
type Unary2 = Fnc<int, (.(int,bool))>;    // same as Unary
type Zero = Fnc<int, ()>;                 // no parameters
type OneUnit = Fnc<int, (Unit)>;           // one Unit parameter
type OneEmpty = Fnc<int, ((||))>;         // one empty Tuple parameter
type Mapper<T,R> = Fnc<R, (T)>;
```

The return argument is an ordinary type context, not a parameter-tuple context; use explicit tuple notation or a named Tuple type when tuple shape is intended. No raw numeric literal parameter, runtime type value, third generic argument, implicit routine-to-fnc conversion, or implicit packing is introduced. Retain the distinction between directly callable routines and first-class fnc identities; static callback specialization does not prove general callable storage or dynamic dispatch. The older scalar `Fnc<int,int>` form is a compatibility question, not a guaranteed spelling in the new profile. A backend may retain it in an explicit legacy profile pending migration; no change of its existing meaning.

## Nested products and ordinary delimiters (clarification 2026-11-28)

Tuples, structural Records, Arrays, Maps and Entries compose recursively, subject to the ordinary type, allocation, ownership, and resource bounds. Nonempty Records with named fields can omit brace bars: `{name="hello", age=5}` and `{|name="hello", age=5|}` have the same shape. Parenthesized named fields such as `(name="hello", age=5)` are Records. An unlabeled positional list without a definitive Tuple expectation does not become an anonymous Record merely because it contains values. Preserve the existing explicit tuple rule; the proposed removal of bars from anonymous positional lists was not adopted. `()` remains Unit by default and can construct an empty Record or Tuple only in the separately specified definitive context.

```atto
const x = (|
    {name="hello", age=5},
    (|{count=42}, {active=true}|)
|);
const rows = [
    (| (|{name="a"}, {name="b"}|), (|{count=5}, {count=6}|) |)
];
const Tuple[Record,Tuple[Record,Record]] t =
    ({name="hello"}, ({count=42}, {active=true}));
const Array<Tuple[Tuple[Record,Record],Tuple[Record,Record]]> a =
    [(({name="a"},{name="b"}),({count=5},{count=6}))];
const named = (person={name="hello"}, metadata=(count=42, active=true));
```

Explicit tuple/record markers and definitive nested type context may be combined at any depth. An inferred Array or open Record alone is not a definitive nested Tuple expectation. Preserve structural field names, slot order, nesting, and once-only evaluation. Reject missing slots and mixed named/positional items rather than guessing field names. See 146 aggregate target vectors and 135 callable/Entry target vectors; neither registry is a compiler or guest execution receipt.

## Pair bindings and canonical key quotation (owner-directed 2026-11-28)

Retain [Pair literals and bindings v3](pair-literals-and-bindings-v3.md). In separate equivalent scopes, `const v := 5;`, `const v = v := 5;`, `const v = "v" := 5;`, and `const v = Pair.of("v", 5);` construct the same nominal Pair<int>. A bare Pair key is the lexical identifier spelling, not a lookup. Only the payload uses ordinary initializer scope; no early binding or implicit unwrapping. Pair<V> remains distinct from Entry<string,V>, Tuple and Record.

Canonicalize a proven explicit same-name initializer `const v = v := 5;` to `const v = "v" := 5;`. Preserve declaration sugar, intrinsic construction, comments and the separate roles of named arguments and Record fields. General rewrites require parser-backed identity, decoded key, payload, effects and ownership preservation. [atto-format #110](https://github.com/atto-lang/atto-format/pull/110) initially covers complete single-line same-name declarations with decimal literal payloads.

The prior immediate-call positional-Pair rule is superseded by the owner-approved named-Pair argument amendment below. Explicitly grouped Pair expressions and named arguments containing Pair values remain distinct. Standalone `(v = 5)` is a Record. Retain explicit tuple/context requirements and group mixed Pair/Entry chains.

Local Z3 4.13.3.0: 39 counterexample queries UNSAT and six positive controls SAT across the abstract grammar, recursive type and Pair models. The new Pair model contributed 16 UNSAT queries and three SAT controls. These prove modeled properties only; concrete lexer, formatter, evaluation effects, ownership and backend execution remain independent verification gates.

## Collapsing and reflective Records; named-Pair arguments (owner-approved 2026-11-28)

This amendment supersedes conflicting Pair item/call rules in [Pair literals and bindings v3](pair-literals-and-bindings-v3.md), [recursive products v1](recursive-product-literals-v1.md), earlier static spread rules, and historical conformance models. Preserve declaration sugar, nominal Pair/Entry separation, explicit tuple syntax, contextual empty rules, ordinary named Record fields, and field-capture rules. This is a new language-profile target, not a claim of implemented compiler support.

### Parenthesized versus brace Records

```atto
const p = ("v" := 5);       // grouped Pair<int>
const t = .("v" := 5);      // Tuple[Pair<int>]
const a = (:, "v" := 5);    // Record{v:int}
const b = .{"v" := 5};      // Record{v:Pair<int>}
const c = (:);             // empty Record
const d = .{};             // empty Record
```

A Pair item in a parenthesized Record constructor contributes its static key as the field label and its **payload** as the field value. A Pair item in a brace Record constructor contributes its static key as the field label and its **whole nominal Pair** as the field value. This reflective construction means a statically resolved self-describing field, not runtime reflection or dynamic shape discovery. The latter is equivalent to `{v = ("v" := 5)}`, not `{v = 5}` and not a conversion to an anonymous `{key,value}` Record. The former is equivalent to `(v = 5)`. Apply the brace rule to ordinary nonempty Record braces, explicit brace-bar Records and dot-prefix Records. An empty explicit Record has the same identity in all forms. Neither constructor recursively unwraps its field payload. Ordinary labeled fields and captures store their RHS unchanged. Record.of retains its separately specified explicit collapsing factory behavior. Map.of retains its existing intrinsic contract.

The prefix marker is a colon followed by the closing parenthesis or a comma introducing a nonempty item list: `(:)`, `(:, v := 5)`, `(:, v = 5)`. `(:v)` remains field capture, not the new marker. `(:,)` is rejected in this initial profile (no empty trailing item); use `(:)`. Whitespace/comments between tokens follow existing lexer rules. In a definitive Record context a parenthesized Pair item list is collapsing; without such context or a Record marker, a single parenthesized Pair is grouping and a positional list does not infer Record. A bare tuple of Pair values is never implicitly converted to Record. No special grouped-call exception is introduced. Explicit `(:, ...)` may be used as a complete Record argument.

Keys contributing Record fields must have statically proven, valid decoded identifier names. A prebuilt Pair can be admitted as an explicit Pair item only when the key is independently proven and ordinary ownership permits projection/transfer. Reject duplicate fields, including collisions between Pair items, ordinary labels and captures, before emission. No runtime key reflection, implicit copy, extra move, or repeated evaluation. Preserve the payload or Pair as specified; unsupported projection/lowering rejects. Ordinary Map entry rules stay separate.

### Named-Pair calls

```atto
fnc foo(int m1, bool m2): void { }
foo(m1 := 5, m2 := true);
foo(m2 := true, m1 := 5);
foo(m2 = true, m1 = 5);
foo(m2: true, m1: 5);
const m1 := 5;
const m2 := true;
foo(...m2, ...m1);
foo(...(m2 := true), ...(m1 := 5));
foo(...(:, m2 := true, m1 := 5));
```

At the immediate ordinary call-argument delimiter, an ungrouped inline `IDENT := expression` (or decoded valid quoted identifier `STRING := expression`) is a named-Pair argument: bind the lexical key to the resolved formal slot and use the RHS as the argument value. The syntax role is committed before overload resolution, including when the key is unknown or the type mismatches; never fall back to positional Pair. `bar((p := 5))`, `bar(Pair.of("p",5))`, and `bar(p = ("p" := 5))` pass a whole Pair, the last by name. Preserve `bar(p = p := 5)` as a named argument containing a Pair because the outer item role is already committed. The special intrinsic factory input contracts remain separate. Use the explicit `...pair` form for a previously constructed Pair. This adds no meaning to `!`.

An explicit spread of a nominal Pair with statically proven valid key contributes exactly one named slot and the payload. A Record spread binds by field name and passes each whole field value. A Tuple spread or .apply remains positional and passes each whole element; never inspect Pair keys within a Tuple. An open/unknown shape, unknown key, missing trustworthy parameter names, incompatible type, duplicate or missing required slot, or nonempty positional argument after named phase rejects. Ordinary defaults retain existing rules. Source-order evaluation is separate from ABI slot association: evaluate callable and each written operand once, then associate temporaries; if evaluation fails, later operands/callee do not run. A prebuilt aggregate is not reconstructed. No implicit copying, extraction beyond the one explicit Pair layer, or ownership bypass. A reflective Record spread can satisfy Pair-typed named formals, not scalar ones.

The legacy spelling `foo(...(m2 := true, m1 := 5))` is not a new anonymous collapsing Record syntax; if a legacy edition treated it that way, preserve that edition explicitly. In the strict profile use `foo(...(:, m2 := true, m1 := 5))` or individual Pair spreads. Do not silently change positional Tuple spread.

### Formatting and evidence

Do not interchange collapsing and reflective constructors when Pair items are present. Preserve grouping of positional Pair arguments, explicit markers, declaration sugar, named-Pair call roles, source-order effects, comments and decoded key identity. The same-name Pair key quotation rule remains limited to proven Pair expressions; do not rewrite by guessing call roles. The [new target vectors](../conformance/pair-spread-record-v2.json) supersede incompatible historical call-role fixtures in the new profile. Require real parser/type/formatter/guest tests across all backends, including reverse order, duplicate labels, nested Pair payloads and non-Copy ownership witnesses.

Formal-model evidence: local Z3 4.13.3.0, 24 counterexample queries UNSAT and four positive controls SAT in the new abstract model. This covers constructor distinctions, normalized call roles, symbolic three-slot named binding, fail-stop abstract scheduling and one-layer projections. It does not prove actual expression evaluation, unbounded call planning, full parsing, effects, ownership, or compiler/formatter correctness. The previous Pair model's positional-call rule is historical, not evidence for this revision.

## Record key domains and aggregate factories (owner-directed 2026-11-28)

This amendment supersedes the earlier restrictions requiring all Record labels to be valid identifiers and rejecting mixed Pair/Entry Map items. It preserves static Record shape, ordinary ownership and exact field identity; it does not introduce runtime reflection. `(:)` is an explicit empty Record and `()` is Unit by default; `(.)` always denotes Unit. A named Unit field is written `(:, signal := (.))`. The unlabeled `(:,.)` remains rejected until a field-naming rule is agreed. `const Record r = {};` and `const Record r = (:);` have the same empty structural shape. Untyped `{}` defaults to Map.

### Key domains and kind commitment

Parenthesized Record construction and direct Record.of association items require static identifier-compatible labels. In brace Records (ordinary, bar-delimited or dot-prefixed), quoted ordinary string labels may be arbitrary statically known decoded strings, including whitespace, punctuation and case distinctions; no trimming, case folding or independent Unicode normalization. Bare labels obey existing identifier rules. Static bracket access can use exact nonidentifier keys; ordinary named spread still requires each key to resolve to an actual formal identifier. Duplicate decoded labels reject regardless of source spelling or item form. No second nominal Record type is introduced.

In ordinary braces inspect complete top-level items, independent of their order: named field/capture items select Record, Entry arrows select Map, Pair items are neutral. Named fields mixed with Entry arrows reject. A definitive Map expectation admits Pair-only braces; absent a definitive expectation, Pair-only braces are reflective Records. Explicit Record markers always select Record and reject Entry arrows, even under a Map expectation. An expected type cannot override a committed contradictory kind; no speculative overload decides the meaning. Preserve existing quoted-colon compatibility rules. Pairs in a brace Record retain whole Pair values; in a Map they contribute key and payload, exactly like compatible Entry items.

### Authenticated factory forms

```atto
const Record a = Record.of("foo" = 5, "bar" := 5,);
const Record b = Record.of({"foo" = 5, "bar" := 5,});
const Map c = Map.of("foo" => 5, "bar" := 5,);
const Map d = Map.of({"foo" => 5, "bar" := 5,});
```

Direct Record.of arguments are intrinsic constructor items, not ordinary named-Pair call sugar. Consume named fields and Pair operands; Pair keys become field labels and payloads become field values. The single-Record-argument overload preserves existing fields and their complete types, including reflective Pair fields and arbitrary quoted keys; no implicit recursive unwrapping or copy. Do not mix the single aggregate argument with direct field items. A Map operand is not a Record input.

Direct Map.of admits compatible Pair and Entry associations, both arrow spellings, and existing authenticated legacy overloads. The single Map argument form accepts a complete Map, with independently resolved intrinsic context available for Pair-only brace input; preserve existing associations. An explicit Record is not implicitly converted. Resolve actual intrinsic identity before special argument admission; a user-defined/shadowing callable does not inherit the rule.

Map.from_list accepts Array/List of compatible Pair or Entry associations; compatible heterogeneous association element types need a proven common K,V, without silently widening to unchecked Any. Map.from_record accepts a Record with known field shape and produces string-keyed Map entries containing each entire field value. Preserve exact decoded keys and nominal Pair values. Require ordinary Hash/Eq, compatible types, ownership and allocation checks. Statically provable duplicate Map keys reject; runtime duplicates must fail rather than overwrite, with the exact runtime error/API contract pending. All operands evaluate once in source order; no implicit copies, consuming transfers or extra allocations are licensed by the syntax. Formatter must never replace direct factory arguments with a brace operand or vice versa unless typed semantics and effects are proved equivalent.

See [40 new target vectors](../conformance/aggregate-factory-v3.json). Local Z3 4.13.3.0 checks: 24 counterexample queries UNSAT and four positive controls SAT, abstract kind classification, constructor/projection and key-domain rules only. No concrete lexer, Unicode normalization, runtime conversion, hash/equality, ownership, or actual compiler proof is claimed.

### Bounded grammar verification and lambda body ownership

The executable [arrow grammar derivation checker](../conformance/verify-arrow-grammar-v1.mjs) enumerates all terminal token sequences of the reduced grammar through 12 tokens, counting distinct production derivations with saturation at two. Independently reproduced by a Python dynamic-programming implementation: 49,161 value sequences and 2,459 type sequences, with zero multiply derived sequences in either context. The initial 10-token JavaScript model had 6,557 value and 472 type sequences and all 26 targeted membership controls passed. A corrected negative-control grammar admits a bare lambda as an unrestricted Entry operand, without redundant unit productions: it has 16 ambiguous sequences through seven tokens, including `|id| -> id -> num`. A bare lambda body owns the following complete expression; using a lambda as an Entry key requires grouping the complete lambda. This model covers abstract identifier/numeric tokens, grouping, explicit tuple forms, wrapped typed and unwrapped lambda headers, Entry arrows, and dotted callable types. It omits name resolution, literal values, arithmetic/control grammar, generics, Map/Record item grammar, Pair syntax, formatter and runtime ABI; no unbounded or implementation-refinement proof is claimed. The checker is independently reproducible with Node, and is not evidence of any backend PASS until actual exact-head compiler tests execute.

## Candidate follow-up: grouped capture and normalized Record marker (2026-11-28)

This is a **decision candidate**, not a normative change to prior accepted syntax. It reconciles the owner's latest question with the earlier capture and Record-key-domain proposals (#324 and this branch). Preserve legacy `(:v)` Record capture in its existing edition until the proposed new meaning and migration are explicitly approved.

- `:v` in a Record item list captures the initialized lexical binding v with static field name "v"; an ordinary destructuring pattern is a separate binding context. No implicit copy, move or reflection. `{v:v}` and `{:v}` have the same shape and field value.
- `v: :v` rejects: bare capture is an item, not an ordinary expression.
- Candidate `(:v)` is an expression of nominal Pair<V> with key "v" and payload v, equivalent to `"v" := v`. `v: (:v)` stores the whole Pair (not just v). This meaning is proposed, not yet owner-approved.
- `{:v}` and `{:r,:v}` are Records, including in an argument list. `log.info(v,{:v},{:r,:v})` has three positional operands. `log.info((:v))` would have one Pair operand; bare `:v` at a call site is not admitted by this candidate.
- `(:)` is an explicit empty normalized Record, and `(:,v)` is a one-field normalized Record capturing v. In this marker-delimited context only, a bare lexical identifier item captures its own name and value; `(:, :v)` is equivalent. `(:,)` rejects. `(:,v:expr)` stores the expression. Existing collapsing Pair item semantics remain separate.
- `.{...}` and a Record-classified ordinary brace literal construct general closed Records; `const Record r = {};` and `const Record r = .{};` denote the empty Record. Uncontextualized `{}` is still Map. An explicit Record cannot become Map by expected type; captures do not silently become entries.
- A normalized Record requires identifier-compatible, statically known keys. A general Record permits arbitrary statically known decoded labels in the existing unambiguous quoted-equals form. Compare exact decoded strings; no trimming, case folding or Unicode normalization. The candidate treats the key domain as a checked shape constraint rather than silently creating a second nominal type; reconcile distinct DynRecord in #324 before adoption. Ordinary Record with valid keys can satisfy the normalized constraint without renaming. Explicit Map-to-Record conversion requires known closed shape, unique static labels, appropriate key domain, typed field values and ownership; unknown/dynamic Map shape must not be spread implicitly. No new conversion API is approved.
- Reject invalid shape and statically provable duplicates before evaluating initializer expressions. Valid initialization evaluates once in source order and keeps nested values unchanged.

Model evidence: `node conformance/verify-record-capture-candidate-v1.mjs` enumerates 1,207 expression and 342 call token strings through 10 tokens, with zero ambiguous derivations. Independent span recognition passed 30 targeted witnesses, including the full logger call. Adding the old colon-capture production to the candidate produces two derivations for `(:id)` (negative control). Finite shape model: 3,770 cases (1,231 admitted, 2,539 rejected), 944 conversion checks, exact-key and initializer-trace checks. The abstract identifier-validity predicate is not a Unicode lexer proof; model does not establish production compiler acceptance, runtime allocation, ownership or logger ABI. No migration until owner confirmation.


### Capture verification follow-up

The separate [SMT model](../conformance/record-capture-key-domain.smt2) (Git blob `564b0d85e52655943177244a6b46633f0fa55d73`) was executed with the local Z3 SMT-LIB interface: 13 counterexample queries UNSAT and four positive controls SAT. It models lexical binding availability, exact captured value identity, rejection without state changes, duplicate decoded keys, noninterference between different fields, the candidate identifier-domain guard, edition-specific capture roles, and explicit closed Map conversion admission. Exact strings are not normalized or renamed. The identifier-domain and ownership predicates are assumptions, not proofs of a concrete Unicode lexer, borrow checker, or Map converter. The candidate's grouped Pair meaning and normalized-domain syntax are not adopted by this check.

The independently rerun bounded candidate grammar checker found 1,207 unique expression token strings and 342 unique call strings through ten tokens, zero ambiguous derivations, 30 targeted witnesses, 3,770 shape cases and 944 conversion checks. The intentionally conflicting dual interpretation of `(:v)` yields two derivations. Current-edition compiler tests retain `(:v)` as a Record. In atto-source.js #292 at exact head `a6ec54f068079190a668095d0b7314c8b4adbae7`, 51/51 focused adapted V8 groups executed (814 equality and 1,110 rejection assertions); the new capture matrix includes 82 positive cases and 12 negative cases. The supported profile remains closed constexpr scalar/nested Record metadata, not arbitrary runtime capture or logger execution. .NET #392 adds scalar capture with proven const bindings and authored CoreCLR witnesses, not executed. No syntax migration or full compiler refinement is claimed.

## Approved normalized Record constructor equivalences (2026-11-28)

The owner approved the marked and unmarked normalized Record constructors. This section is the normative target for this subset and supersedes conflicting restrictions on unquoted parenthesized labels in #324. It does **not** resolve the separate proposal to reinterpret legacy `(:v)` as a Pair; preserve its existing Record meaning until explicitly migrated.

```atto
const r1 = (name: "Alice", age: 30);
const r2 = (:, name: "Alice", age: 30);
const r3 = (name = "Alice", age = 30);
const r4 = (:, name = "Alice", age = 30);
const name = "Alice";
const age = 30;
const r5 = (:, name, age);
const r6 = (:, :name, :age);
```

All six produce the same normalized closed Record shape and equal field values, with identical typed lowering for equivalent field expressions. The explicit marker is a parse-time commitment only, not a nominal type, allocation selection, or runtime tag. The parser consumes `(:)` as the empty Record and `(:,` as the nonempty Record prefix before ordinary grouping, tuple or lambda lookahead. `(:,)` is invalid. In marked constructors only, an identifier immediately followed by a comma or closing parenthesis denotes lexical field capture. Unmarked named fields use identifier colon or equals; neither separator may change the meaning or reorder evaluation. Preserve existing explicit colon captures and legacy quoted/Pair forms in their own admitted profiles; the explicit normalized constructor must not silently admit arbitrary nonidentifier keys or positional expressions. All fields use ordinary type/ownership checks, lexical resolution, duplicate detection, and source-order evaluation. No speculative expected-type reclassification, no implicit map conversion, no capture of uninitialized names. The formatter preserves the explicit prefix and chosen field separators. The marker is a constant-lookahead dispatch path; no measured wall-clock compiler speedup is claimed.


## Canonical Record key delimiters (owner-directed 2026-11-28)

For normalized parenthesized Records, quoted static identifier-compatible labels use single quotes in canonical formatter output (`(:, 'foo' = "bar")`). General explicit brace Records (`.{...}` and `{|...|}`) use backticks for quoted static string labels, e.g. `` .{`foo` = "bar"} ``. Backtick labels with no substitutions denote their exact decoded string; neither single nor double quote inside them needs escaping. A literal backtick is escaped as `\` followed by a backtick, a literal backslash as `\\`, and a literal interpolation introducer `${` must be escaped as `\${` so no expression is evaluated. Interpolation in a field label is admitted only if the subsequent constexpr-key rule proves a static string label; otherwise reject. Preserve decoded Unicode scalar sequences, case, whitespace, and punctuation without normalization; duplicate detection uses decoded identity, not delimiters. Parenthesized quoted labels still require the existing identifier-domain check. This amendment supersedes the prior double-quoted-only examples for static equals labels; all three static string spellings are target input forms, not a claim of backend admission. It does not change quoted-colon Map compatibility, Entry arrows, Pair items, bare capture, unquoted identifiers, or string values. Formatter must commit the literal kind before selecting canonical delimiters; unknown/ambiguous syntax or unsupported escapes remain untouched rather than guessing. See atto-format #111 for the bounded explicit-constructor formatter implementation; lexer, compiler and guest parity must be verified separately.


## Compile-time computed Record keys (owner-directed 2026-11-28)

This supersedes the restriction against all interpolation in Record labels above. In explicit general Record constructors `.{...}` and `{|...|}`, and explicit normalized `(:, ...)` constructors, `[expr] = value` and backtick interpolation may resolve a static string label. Example: `const foo = "xyz"; const Record r = .{ [foo] = "bar" };` and `` .{ `${foo}` = "bar" } `` have the same closed shape as `` .{ `xyz` = "bar" } ``. The key expression must be proven constexpr, pure, initialized and string-valued; no runtime evaluation, implicit String coercion of a bracket operand, or speculative Map conversion. Interpolation follows the existing compile-time string conversion contract; support for particular constexpr operators is backend-dependent until proved. Normalized constructors check the resolved label against the identifier domain, not the source expression spelling. Duplicate detection compares exact decoded/resolved labels across literal, capture, Pair and computed items. Reject a dynamic key or duplicate shape before runtime initializer execution. Evaluate admitted value operands once in source order, applying ordinary ownership rules. Preserve interpolated and bracket key syntax in formatting; never replace either with a literal or one another. Runtime-computed keys require a separately specified Map/dynamic Record facility. This does not establish a new DynRecord nominal type or change legacy `(:v)`.

The finite model `conformance/constexpr-record-key-model.mjs` checks bounded admission and ordered publication against an independent reference. It is not a proof of the production lexer, constexpr evaluator, borrow checker, or runtime ABI.


## Zero-argument callable aliases and ADT composition (owner direction 2026-12-02)

The owner requests `type D = () => int;`, `type D = (). -> int;` and `type D = (). => int;` as equivalent callable aliases. The following target admits the empty parenthesized undotted header for either arrow, including `() -> int`, in type position. Both dotted bar forms (`||. => int`, `||. -> int`) and `Fnc<int, ()>`, `Fnc<int, .()>`, `Fnc<int, (||)>` normalize to the same zero-parameter signature returning int. This is a narrow contextual compatibility amendment, not a global arrow rewrite. Nonempty undotted `(K) => V` and `(K => V)` retain their existing strict-profile Entry interpretation; broader nonempty legacy callable syntax remains a separate edition decision. Do not infer callable types from uppercase names or from runtime values. In value position the existing lambda, Unit and Entry grammar remains unchanged. A formatter must preserve arrow ownership and may preserve the original admitted type spelling.

A callable type's identity includes its ordered parameter types and arity, exact return type, effects, ownership/lifetimes and calling convention as specified by the callable contract. Zero parameters, one Unit parameter, one empty Tuple parameter and one empty Record parameter are distinct; two separate arguments are not one tuple argument. Do not implicitly pack, unpack or erase zero-size parameters. A function returning an aggregate, ADT, Entry or another callable retains the complete result type. `: infer` and `typeof binding` resolve the same signature before specialization and emission, without executing the initializer or erasing the signature to Any.

`Option<D>`, `Result<D,E>`, `Result<T,D>`, nested Option/Result, Records, Tuples, Arrays and Maps may hold first-class callable values only under their normal storage, capture, lifetime, ownership and effect rules. Direct callback specialization does not establish general callable-value storage, indirect invocation, closure environments or actor transport. No implicit routine-to-fnc conversion, effect erasure, dynamic lookup, runtime code generation or GC fallback is authorized. ADT projection requires correct tag checks; discard patterns never invoke or fabricate a callable. ADT equality/hash rules are independently constrained; no new equality relation for function values is introduced. Fully AOT execution must prove finite callable targets or an approved checked dispatch ABI before emitting native/guest code. Unsupported profiles must reject before artifact emission, not silently coerce types.

See [167 callable/ADT/infer target vectors](../conformance/callable-adt-infer-v1.json) and [bounded host reference](../conformance/verify-callable-adt-infer-v1.mjs). The source registry is TARGET_ONLY; the reduced reference accepts the nine explicitly enumerated zero-argument forms and checks selected type distinctions, host callback invocation and ADT tag/payload rules, not full parser disambiguation, actual compiler/runtime storage, effects, ABI or ownership. The isolated authoring model executed 81 alias comparisons, 144 shape comparisons, 99 ADT checks, 27 host callback invocations and 33 rejection controls. All new production parser/formatter/guest cases remain NOT_EXECUTED until exact-head backend receipts exist.
