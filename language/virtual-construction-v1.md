# Virtual construction methods

Owner direction, 2026-12-20. The type-qualified calls below are compiler-recognized virtual methods. Backend coverage is tracked separately.

| Resolved owner | Virtual call | Equivalent construction | Result |
| --- | --- | --- | --- |
| Identity class C | `C::new(args)` | `new C(args)` | Fresh logical identity of C |
| Struct S | `S::make(args)` | `make S(args)` | Initialized value of S |
| Struct S | `S::make{values}` | Direct positional field initialization | Initialized value of S |

Here virtual means the compiler supplies the entry for the resolved nominal type. No instance exists on entry. Neither call performs static function lookup, requires a vtable slot, nor dispatches through a partially initialized receiver. The programmer supplies initialization logic via existing constructor declarations. No static declaration, extension or inherited factory can replace this entry. This supersedes the static-factory interpretation of these operations in [#293](https://github.com/atto-lang/atto-spec/issues/293). Use separately named functions for custom factories. Legacy dot syntax and contextual factory migration remain separate decisions.

## Direct struct shapes

`S::make{e1, ..., en}` initializes the n instance fields of S in declaration order. The delimiter decides the operation before overload resolution. Parentheses always use the constructor path. Braces never select a constructor, including a constructor with exactly the field types. Preserve the delimiter through parsing, formatting and lowering.

The zero-field case follows the same rule. `A::make{}` constructs a fieldless A directly, even if A declares no constructor, requires constructor arguments or has ambiguous zero-argument overloads. `A::make()` requires a unique applicable constructor. If A has a required field, empty braces cannot call a zero-argument constructor to supply it. A fieldless value still has its nominal type and occupies one logical position in an enclosing shape, even when its representation uses no scalar slots.

```atto
define struct Abcd {
    int foo;
    bool bar;
} with {
    constructor(int foo) {
        self.foo = 5;
        self.bar = true;
    }
}
const Abcd x = Abcd::make(9);        // foo = 5, bar = true
const Abcd y = Abcd::make{9, false}; // foo = 9, bar = false
```

An authored constructor alone does not block this explicit form. Require access to the shape and each field at the call site. Preserve encapsulation of factory-only types. Check each positional value against its declared field type and ownership rules. Require exactly one value per field, without defaults, labels or fallback to a different operation. Evaluate once left to right, clean up initialized fields on failure and publish only the complete value. Classes and actors cannot use this form. The existing unqualified and prefix brace rules are unchanged.

## Resolution and lowering for parentheses

1. Recognize a type followed by the single token `::`, the corresponding name and a parenthesized argument list. Preserve other uses of `::`, including context binding. Resolve the owner and generic arguments by nominal identity. Reject a wrong owner kind, unknown type, or inaccessible construction. Actor creation stays on the actor creation path.
2. Select exactly the constructor permitted by the equivalent existing form, including visibility, overloads, ownership and effects. Empty parentheses request a valid zero-argument construction. They grant no implicit defaults, field writes or aggregate bypass. Preserve [struct overload and delegation checks](struct-construction-v2.md) and [class arity rules](../spec/27-aot-overloads-nested-and-binary-patterns.md).
3. Lower to the same checked construction operation as the equivalent form. Evaluate arguments once in source order. For a class, obtain storage under the active allocation policy, bootstrap the instance and run its initializer chain once. For a struct, initialize the value in a legal destination, including registers or inline storage where possible. The spelling imposes no heap allocation on structs.
4. Publish the result only after required fields are initialized and final fields assigned exactly once. On failure, unwind initialized resources and release any reserved storage under the existing ownership rules. Propagate the original failure. No partially initialized result may escape.

## Rejection and compatibility

The qualified form takes one construction operation per call. Reject `new C::new()`, `make S::make()`, a split `: :` token and a bare entry used as a callable. Whitespace between whole tokens remains legal. Resolve the type before selecting an initializer. An unknown or wrong-kind owner must never fall through to a user function, a same-shaped type, a module member or a dynamic property. These restrictions apply only to construction syntax. Preserve unrelated identifiers named `make` and existing named factories.

## Conformance

The [shared executable cases](https://github.com/atto-lang/atto-platform-conformance/pull/2350) include independent prefix controls and rejection cases. Rejection requires a compiler diagnostic and no artifact. A timeout, compiler crash or guest trap fails the case.

For each supported profile compare checked IR or emitted code and execute both spellings. Include zero and nonzero arities where available, wrong kind, unresolved owner, invalid arity, incomplete initialization and invalid argument types. Check fresh identity across repeated class construction, value independence across struct construction, and cleanup on failed initialization where the runtime supports those observations. Unsupported profiles must report coverage separately.

## Optional out-of-line struct declarations

A struct declared with braces or `as … end` may attach constructors using either header below. Each example declares a different overload.

```atto
define struct Abcd as
    int foo;
    bool bar;
end

define constructor on Abcd() {
    self.foo = 0;
    self.bar = false;
}

define pub constructor on Abcd with (int x) {
    self.foo = x;
    self.bar = true;
}

define mtd on Abcd get_foo(): int {
    return self.foo;
}
```

Recognize `on` contextually after `define [pub] constructor` or `define [pub] mtd`. The owner is a nominal type. The constructor parameter list is mandatory, including empty parentheses. Only the preceding `with` is optional. Prefer `define constructor on Abcd(int x)` in new examples. The compiler supplies the initialization receiver. There is no explicit receiver parameter.

Resolve declarations independently of their order within the permitted ownership scope. Normalize both constructor headers, attached declarations and the [existing owner header](out-of-line-receivers-constructors-and-state-v1.md) into one overload set. Reject duplicate signatures across spellings. Preserve visibility, ownership, effects, delegation and definite initialization. An out-of-line method has the same receiver as its attached equivalent. Neither declaration spelling changes how `::make(...)` and `::make{...}` are selected.
