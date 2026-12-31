# Struct construction and attached behavior v2

[Virtual construction](virtual-construction-v1.md) adds `Point::make(args)` to the parenthesized constructor forms below. It shares their checks and lowering. The explicit `Point::make{x, y}` form instead initializes accessible fields directly in declaration order, even with authored constructors. Static factories such as `diagonal` remain separate.

Status: **PROPOSED / NOT_EXECUTED by guest compilers**. This amendment extends the owner-approved grouped/chained attachment target in [v1](out-of-line-receivers-constructors-and-state-v1.md). Adoption is edition/profile gated. It does not silently change the older [class arity-only profile](../spec/27-aot-overloads-nested-and-binary-patterns.md), the [no-default initialization contract](../spec/28-explicit-initialization-no-implicit-defaults.md), or the [fresh identity return qualifier](fresh-return-types-v1.md).

## SC2-01 — Surface grammar and normalization

```atto
define struct Point {
    int x;
    int y;
} with {
    pub constructor() {
        constructor(0, 0);
    }
    pub constructor(int n) {
        constructor(n, n);
    }
    pub constructor(bool origin) {
        constructor(if origin then 0 else 1);
    }
    pub constructor(int x, int y) {
        self.x = x;
        self.y = y;
    }
    pub mtd sum(): int {
        return self.x + self.y;
    }
    pub static fnc diagonal(int n): Point {
        return Point(n, n);
    }
}
```

A grouped attachment is the canonical formatter presentation for multiple members. Chained attachments and authorized out-of-line declarations normalize to the same owner/member AST; preserve comments. A constructor header has no explicit result type in a grouped attachment. Out-of-line v1 owner and optional : self rules remain. Static fnc has no instance receiver, must declare its return type, and is called through the resolved owner; it is an ordinary callable, not a special constructor slot. Existing method return spellings remain. No new destructor/invariant/trait grammar is admitted here.

## SC2-02 — Value creation versus identity creation

- Point(args) and make Point(args) resolve the same constructor, with identical ownership, effects, result type and lowering. Bare calls obey normal lexical lookup; prefix make requires an unambiguous accessible nominal type, with no fallback from a shadowed name to a hidden type. make is contextual only in the new expression profile and remains a legal ordinary identifier elsewhere.
- For a struct without authored constructors, Point{field: expr} and make Point{field: expr} select the same generated checked aggregate initializer. The separately gated equals-field form stays limited to its existing generated-initializer contract. Prefix make does not create a new equals-label dialect.
- Except for the explicit accessible positional shape above, a custom constructor blocks external aggregate and equals-field bypasses, including make and reconstruction. Explicit defaults are not synthesized. A zero-field generated literal is distinct from an authored zero-arity constructor.
- Compatibility boundary: the existing JS bounded attached-value profile admits `make T{...}` and contextual `make {...}` for an authored, uniquely selected bijective fieldwise constructor. This is a constructor call, not an unchecked aggregate write. Preserve the old profile without silently widening v2: strict v2 rejects unqualified and prefix authored-constructor brace forms (including contextual forms) until an explicit proof-carrying adaptation is adopted. A later adapter must prove visibility, unique exact owner/signature, source-order evaluation, complete constructor-body equivalence and cleanup; merely matching field names or types is insufficient. See atto-source.js #405/#821. Parenthesized `make T(...)` is the common migration spelling.
- new C(args) creates a fresh logical identity for an identity-bearing class. new S(args) for a struct, make C(args) for an identity class, and make/new for actors are invalid in this profile. Actors use spawn. Physical placement and explicit owned allocation are separate capability contracts; make does not mandate a stack allocation and new does not mandate a physical heap allocation.
- Qualified C.new(args) remains a separately gated compatibility candidate; do not infer support here. S.make(args) is an ordinary user-declared static factory, never an automatically generated alias. No fallback between named factories and constructors. Existing independently specified Type.of collection factories remain unchanged.
- Preserve new T in return-type position as the existing class-freshness refinement; make is not a return-type modifier.

## SC2-03 — Exact-type struct overload profile

For the initial v2 fixed-arity profile, a constructor key includes authenticated package/module, nominal owner identity, callable kind, source arity and canonical static parameter-type vector. Inline/out-of-line declarations share this namespace. Canonicalize transparent aliases; retain nominal identity and concrete generic instantiation. Reject duplicate keys, erased/generic collisions that cannot be proved disjoint, and differences only in labels, ownership/borrow qualifiers, effects or result markers. No implicit conversions, numeric widening, dynamic type tests or ranking by declaration order. Same-arity primitive and distinct nominal types are deliberately admitted for structs only in this profile; the earlier class profile remains arity-only. A class v2 extension needs its own adoption/migration.

All overloads of a given arity must have the same ordered label vector if named calls are admitted for that family; otherwise the family is positional-only. Named labels cannot distinguish overloads. Bind labels without evaluating expressions; reject duplicate, unknown and missing labels. Determine exact static argument types; a contextual literal with multiple possible candidate types is ambiguous unless explicitly typed. If exactly one accessible candidate matches, evaluate each provided argument once, left to right in source order, then reorder checked temporaries for ABI binding. Never silently copy, move, or retain an ordinary borrowed argument. A moved or copied aggregate must follow existing ownership syntax and capabilities. Unsupported ownership or lifetime proof rejects.

Defaults/variadics in this new exact-type profile are deferred, not silently accepted. Existing separately versioned default-call rules remain; no backend may enable overlapping reachable arities or use a default to select a constructor. Export stable nominal signature IDs and preserve them through specialization, linking, incremental invalidation and AOT lowering.

### Optional extension for struct methods and constructors

This opt-in profile extends SC2-03 with the [v2 omission contract](../spec/27-optional-and-named-arguments.md). Group by nominal owner, callable kind and member name. Merge attached and out-of-line declarations. Index by canonical parameter types in order. The receiver is separate. Reject duplicate vectors even when labels, defaults, omission markers, return types, effects or receiver mutability differ.

For positional arguments, match supplied static types exactly without shifting. Require every remaining slot to be omittable. Prefer a fully supplied signature. Otherwise require one compatible candidate. Reject ties at the call even if one candidate needs fewer defaults. Check receiver and ownership obligations without retrying a different overload. Evaluate only the chosen defaults, once in formal order after supplied arguments. Shape construction bypasses this selection entirely.

For example, given `read(int x)` and `read(int x, bool flag? ??= false)`, `read(1)` selects the first and `read(1, true)` selects the second. Replacing the first declaration with `read(int x, int count? ??= 1)` makes `read(1)` ambiguous. A required `int? x` still needs an argument.

A compiler can index trailing omissions in a type trie with an exact target and a unique-or-ambiguous omission result at each prefix. This takes linear space in total declared slots plus signatures and avoids enumerating omission subsets. Emit a direct call. Recheck affected callers when a family changes. Named holes, variadics, generic overlap and delegation with omission need separate qualification.

## SC2-04 — Delegation

A leading constructor(args); statement inside an authored constructor delegates to a uniquely resolved sibling on the SAME unpublished destination. It is not a recursive value expression, a second allocation, or a receiver call. It must be the first executable statement, at most once, and cannot use self in its arguments. Resolve the finite delegation graph statically; reject direct/indirect cycles and unresolved edges. A successfully returned delegate establishes complete initialization. No later initialization write to an already initialized field is permitted; ordinary post-construction mutation is not part of the initial delegation profile. An ordinary method cannot call constructor as a statement. Delegation cannot cross owners, call factories, or suspend.

## SC2-05 — Initialization, failure and ownership

Track the initialized-field set separately from physical bytes. For each successful path every required field is initialized exactly once. Reads require proof of the field's initialization and applicable loan authority; whole self cannot be read, returned, captured, published, shared, or sent before successful completion. No implicit zero, None, null, or default capability. No suspension while the construction capability is live in this initial profile. Explicit field initializers count as initialization, never run twice via delegation.

On recoverable failure, unwind exactly the successfully initialized owned subobjects, in reverse completion order, and release any reserved storage exactly once. A failing delegate leaves no published value; the outer frame must not repeat the delegate's cleanup. Borrowed fields must have a lifetime that outlives the resulting value. Fatal process termination is not a promise of recoverable cleanup.

A static factory can return Point, Option<Point>, Result<Point,E>, or any other admitted result. Factory-only validation requires restricting direct shape access as well as constructor access. Static factory names are not constructor overload discriminators; no implicit call or unwrap. Explicit invariant syntax is deferred.

## SC2-06 — Lowering and conformance

Normalize aliases to typed ConstructValue(owner, signature, ordered argument plan, destination, drop plan). Class identity construction uses a distinct operation; actor spawn remains distinct. Inline, SSA and caller-result storage are valid only if evaluation, cleanup, identity and ownership semantics are preserved. No compulsory boxing, per-instance method table, GC or runtime overload search for scalar value structs.

For exact compiler heads require positive compiled guest output, negative semantic diagnostics before artifact emission, source-order effects, failure/drop traces, formatter normalized-AST equivalence, and native AOT/zero-managed-allocation measurements independently. A host model or source fixture is not guest evidence. The initial scalar oracle tests only finite exact signature selection and abstract initialization/delegation; it does not prove parser, ownership, native layouts, or general control flow.

## Integration and overlap disposition

- atto-source.rs #694 and atto-source.llvm #1018 already target grouped/chained scalar members; extend their semantic families rather than introduce competing parsers.
- atto-source.java #818 retains historical arity-only class behavior; atto-source.java #485 covers separate struct implementation. Do not broaden class selection accidentally.
- atto-source.rs #920/#925 qualify .new and ownership separately; atto-platform-conformance #799 covers controller construction/binding. No duplicate alias implementation or automatic .make.
- atto-source.js #405/#431/#821 address contextual field planning and integration; preserve argument source order and do not treat field labels as overload keys.
- Legacy attolang-language-spec.md #58 is historical arity policy, #77 is generated field/equals shorthand; neither is superseded outside the explicit v2 struct profile. atto-spec #152 broad chapter audit needs reconciliation before merge.
- No overlapping compiler branch was modified; full diff review and exact-head CI remain prerequisites for integration.
