# Contextual colon capture and Record key domains (candidate amendment)

Extends unit-tuple-record-v3 (#329) without changing unrelated pattern grammar, Map arrows or Pair nominal identity. `:v` is a named capture item, not a general unary expression. In Record expression item context it resolves lexical v once and stores the complete value under the static identifier v; in binding-pattern context existing checked projection/binding rules apply. These are separate AST roles. No implicit flatten, move, copy or conversion.

```atto
const v = .{x: 5};
const Record a = {v: v};
const Record b = {v: {x: 5}};
const Record c = {v: (:v)};
const Record d = {v: {:v}};
const r = {:v};
log.info(v, {:v}, {:r, :v});
```

a and b have equal field shape/value (not necessarily same object identity). c and d contain an extra record layer v.v.x. Bare {v: :v} rejects; use grouped complete Record, never treat :v as a standalone expression. Anonymous {:v} and {:r,:v} commit Record, not Map. (:v) is capture Record; (:) empty explicit Record; (:, :v) explicit collapsing Record with whole capture. (:,) rejects. The owner-approved normalized constructor amendment in unit-tuple-record-v3.md supersedes the earlier restriction on bare identifier items: in the explicit `(:, ...)` constructor only, an identifier immediately followed by a comma or closing parenthesis captures its lexical binding under its own name. Thus `(:,v)` and `(:, :v)` both store the whole value of v. This rule takes precedence over implicit Pair-item classification for that bare identifier; explicit association items retain their existing collapsing semantics. An ordinary Record value is never implicitly spread. The later [named argument punning amendment](named-argument-punning-v1.md) admits immediate `f(:v)` as a named expansion: `v: v` for ordinary values or the [statically resolved key and payload](pair-key-named-pun-v1.md) for a nominal Pair, not an ordinary expression or a Record. `f((:v))` and `f({:v})` retain the explicitly grouped Record behavior of this profile. Destructuring and other contexts are unchanged.

Typed const Record r = {} and .{} and {||} and (:) are equivalent empty shape; untyped {} remains Map. No speculative overload determines literal kind. Entry arrow selects Map, named capture selects Record; mixing them rejects. At every nesting level commit kind from its own delimiter and item roles.

Key domains: recommend exact arbitrary statically known decoded string labels for brace Record (reflective/unnormalized domain), identifier-compatible labels for parenthesized Record (collapsing/normalized domain). “Normalized” means restriction to identifier-compatible names, NOT trimming, case folding, Unicode NFC or coercion. This follows the final key-domain amendment of #329; do not introduce new nominal Record types without owner approval. Ordinary labels and captures preserve complete values in both forms; only explicit Pair items collapse in parentheses. Duplicate decoded labels reject before emission. Never silently convert Map into Record or spread an open Map into a closed Record; a future checked conversion needs proven finite keys, domain admission, collision detection, per-field typing and ownership. Existing Record-to-Map conversion rules remain separate.

Model scope: reduced token grammar counts derivations through 10 tokens (and explicit longer controls), checks capture expansion and abstract key domains. No complete lexer, Pair grammar, ownership, overload, formatter, runtime or production compiler proof. Removing the restriction on bare capture produces two derivations of (: id). Backend tests must distinguish syntax/pattern/type checks, actual guest execution, and model-only evidence.

## Construction invariant and finite reference check

For a statically admitted field list, the builder starts with an empty key set. Each append has an independently admitted, previously absent exact key; therefore by induction on list length the field count equals the number of items, all keys satisfy the selected domain, and every prior key retains its associated value. The only permitted projection is one explicit association layer in the normalized constructor; an ordinary named item or capture keeps its entire value. Static duplicate/domain rejection precedes evaluation. This proof argument is for the abstract builder, not a claim of compiler refinement, evaluation effects, Unicode lexer correctness or ownership. The executable model independently enumerates all length-0..3 lists over abstract key classes and scalar/record/Pair payloads in both modes; it checks cardinality, source order, exact identity and rejection, with six weakening witness classes. The model does not establish actual side effects, non-Copy moves, allocation or map-to-record conversion.

## Owner-confirmed commitment and ownership refinement (2026-11-28)

`(:v, v)` and `(:v, r)` are compile errors: unmarked parentheses committed by a colon capture may not contain bare positional identifiers or fall back to Tuple. The same applies to `{:v,r}` and `.{:v,r}`. `(:,v,r)` and `(:, :v,r)` are valid marked captures when both names resolve; `(:,v,:v)` is a duplicate. Test nested and call contexts too. The grammar checker explicitly tests these cases.

For every ordinary field initializer with static type T and a legal ownership operation, a capture desugars to that exact initializer. The wrapper has shape `{v:T}`; projecting `v` retains T, including recursive Record, Pair and nominal Map schemas. Induction on the depth of the type tree is immediate because the constructor adds a field edge without rewriting T. The bounded ownership model checks this abstract delegation under simulated authorization states and operation kinds; it does not define real borrow lifetimes or permission rules and does not prove the concrete checker. Reject unavailable/unapproved values before publishing a field. Capture cannot grant a copy, move, share or borrow capability that the corresponding explicit initializer lacks.


## Owner-approved explicit brace-colon Record constructor (2026-11-28)

The explicit brace marker is the brace-domain counterpart of the parenthesized marker. `{:}` is an empty structural Record, never a Map. `{:, item, ...}` commits the expression to a Record before parsing its fields. At this delimiter depth, a bare lexical identifier followed by a comma or closing brace captures its whole value, exactly as `:identifier` does.

```atto
const name = "Alice";
const age = 22;
const a = {:, :name, :age};
const b = {:, name, age};
const c = {:, name: name, age = age};
const Record empty = {:};
```

All three nonempty Records have identical static shape and value. Ordinary `{:name, :age}` remains valid; `{:name, age}` remains invalid. `{:,}` and `{:,42}` reject. `{:,name,:name}` rejects duplicate fields. Anonymous `{}` remains Map; a definitive Record expectation can still select an empty Record for `{}`. Explicit `{:}` cannot be reclassified to Map, Tuple or nominal Struct by context.

The new marker uses the existing brace key domain: exact decoded static labels, including arbitrary strings with equals and admitted constexpr computed labels. It does not switch to the parenthesized identifier restriction or change existing explicit association/spread semantics. For example `{:, "first-name" = name, age}` is a Record; a quoted-colon Map item or Entry arrow does not become a Record field. A marker does not authorize implicit flattening, copying, ownership transfer or runtime reflection.

Recognize a leading colon followed by comma or closing brace only at the literal's own primary-expression delimiter depth; a leading colon followed by an identifier remains the existing capture item. The marker is not an item and does not contribute a field or arity. Commas separate items, including multiline input; trailing comma after a real item follows existing Record rules. Preserve the explicit marker in formatter round-trips; do not extend bare identifier capture to unmarked braces, dot braces or bar braces. Pattern syntax is unchanged by this expression amendment. Evaluate ordinary field initializers once in source order with the same type/ownership checks as explicit named initializers. No extra runtime Map, allocation, or reflective lookup is implied by the spelling. Backend and formatter admission requires independent execution evidence.


## Record kind marker, empty arity and None — clarification candidate (2026-11-29)

The standalone leading colon in `(:)`, `(:, items...)`, `{:}` and `{:, items...}` is a contextual **Record kind marker**. It is delimiter syntax, not an expression, field, type, sentinel, placeholder, wildcard, omission or value of Unit, void, Never, Nothing or Option. It consumes no field slot, produces no initializer, performs no evaluation or ownership operation and requires no representation in the value layout or wire encoding. The parser may retain its source location/style for diagnostics and formatting; the typed builder receives only the actual items.

A colon immediately followed by an identifier in a Record item position is instead the capture introducer: `:v` names a field and resolves the complete lexical value of v. A colon separating a field name from its initializer is an association delimiter. These roles are distinct from the standalone marker.

```atto
const empty = (:);                 // Record, zero fields
const brace_empty = {:};           // same empty Record
const Option<int> missing = None; // typed absence
const r = (:, missing);            // one field missing: Option<int>
const s = (:, missing: missing);   // same field and whole value
```

Proposed clarification for owner review: `(:, None)` does not mean an empty Record and does not create an anonymous or omitted field. Bare identifiers in a marked constructor are lexical captures, not arbitrary unnamed expressions. If None resolves to the builtin absence constructor/value rather than an eligible lexical binding, reject with a named-field diagnostic; require an explicit field label and independently resolved Option payload type (e.g. `(:, missing: None)` under a known member expectation). If the language permits a lexical binding named None in a particular scope, apply the existing binding/reserved-name rules rather than inventing a special Record exception. No new shadowing rule is proposed. A named absent Option occupies one logical field; `None` and `Some(None)` remain distinct. An explicit Unit-valued field likewise occupies one field, not zero. Empty Record is a value of Record type, not absence or Unit.

The marker is recognized only at its own primary-expression delimiter depth, followed by a comma or its closing delimiter. A comma after a marker requires at least one actual field. Do not admit standalone colon as an expression or broaden bare identifier capture in unmarked/dot/bar constructors. No change to constructor evaluation order, association collapse, ownership, key domain, or expected-type rules is intended.

Reference model `conformance/verify-record-kind-marker-v1.mjs` checks the logical field builder and identity rules, not actual tokenization, Option inference, formatter, ownership checking, allocation or compiler emission. The rule for bare builtin None is a clarification candidate, not a claim of existing backend acceptance.


## Aggregate, ADT and explicit inference integration (owner direction 2026-12-02)

Canonical explicit Record field labels use single quotes in both delimiter domains (supersedes the older brace-backtick formatter convention); existing admitted input spellings remain compatible. In a committed Record item list, `:'name'` is a quoted lexical capture, equivalent to `:name` and `'name': name`. Decode the label once, require a valid lexical identifier and initialized accessible binding, and preserve its whole value/type. This is not runtime reflection, interpolation, a Pair item, or an arbitrary expression. Duplicate decoded names across all item forms reject before evaluation. General brace labels may be static nonidentifier strings; that does not make such strings lexical captures. Parenthesized labels remain identifier-compatible. Bare quoted-colon Map syntax in unmarked braces is unchanged; a Record marker is required to disambiguate the new explicit quoted-colon form. Do not reinterpret existing `(:v)` or change the explicit Pair collapse/reflect distinction. Formatter preserves marker style, uses single-quoted explicit labels, preserves capture intent and never rewrites a string/template as a capture.

All four explicit empty Records (`.{}`, `{:}`, `(:)`, `{||}`) have a single closed zero-field shape; `.()` and `(||)` have a single zero-slot Tuple shape. Unit and empty Map are distinct. An independently resolved expected type may specialize unmarked empty syntax only under the existing contextual rules; `infer` is not permission to reclassify explicit delimiters. The marker is not a field. `Some(empty_record)`, `Some(empty_tuple)`, `Some(Unit)`, `None`, `Some(None)`, and the Ok/Err alternatives retain their respective complete static types and variant tags even when payload storage is zero. Tuple slot order, nested Record shape, Map/Entry/Pair nominal identity, and Option/Result type arguments survive nesting, capture, generic specialization and explicit functor operations. No implicit flattening, coercion, allocation, copy, dynamic lookup or erased Any is introduced.

Use existing target `Record<infer R>` / `Tuple<infer T>` named shape binders (see Java #1899 and spec #255), `typeof binding`, and explicit return `: infer` (see return-type-queries-and-inference-v1.md). Bind only after successful checking; reject unresolved ADT type parameters, cyclic returns, shape mismatches, collisions and invalid reuse. Generic constraints and ownership checks still apply. The source fixtures deliberately provide context for both Result type parameters and Option payloads; empty values are not evidence for an unconstrained type argument. ADT discard pattern syntax does not waive constructor payload arity. No new local `infer` grammar is ratified here.

See [aggregate/ADT/infer target vectors](../conformance/aggregate-adt-infer-v1.json) and [host-only oracle](../conformance/verify-aggregate-adt-infer-v1.mjs). The registry is TARGET_ONLY; every production parser, type checker, formatter and actual compiled guest remains NOT_EXECUTED for this addition. The isolated authoring runtime executed the abstract oracle: 64 kind/shape comparisons, 1,152 capture comparisons, 80 ADT checks, 64 closed-type reuse comparisons, 64 invalid capture rejections. These are not concrete parsing, guest execution, allocation or ownership proofs. Run `node conformance/verify-aggregate-adt-infer-v1.mjs` for the committed reference; independently qualify the source registry on every backend with exact-head positive and negative receipts. Existing workflows are not automatically expanded by this file.
