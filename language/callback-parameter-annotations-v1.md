# Callback parameter annotations

This is the callback contract profile of [unified annotations](unified-annotations-attributes-v1.md).
The names below describe static contracts. Backend coverage must be reported
per feature. The first Rust/Wasm implementation covers private, closed
specializations with named scalar targets.

## Reading the two uses of @

In a formal parameter list, an annotation precedes the callable type.
In a statement, the existing [const shorthand](../spec/27-implicit-const-and-const-mut.md)
still introduces a binding. Whitespace does not select the meaning.
An annotation name is not a globally reserved identifier.

```atto
fnc apply(@once @noescape Fnc<int,int> callback, int x): int {
    int @once = 1;
    return callback(x) + once;
}
fnc double_value(int n): int { return n * 2; }
pub fnc main(): int { return apply(double_value, 21); }
```

This returns 43. The parameter requires one call. The local named
`once` holds the integer 1. `int @ once = 1;` is equivalent. A bare `@once = 1;` lacks the required type.
Use `const once = 1;` when that makes a nearby contract easier to read.

## Counts per activation

| Parameter annotation | Minimum successes | Maximum starts |
| --- | ---: | ---: |
| `@never` | 0 | 0 |
| `@optional` | 0 | 1 |
| `@once` | 1 | 1 |
| `@many` | 0 | unbounded |
| `@some` | 1 | unbounded |
| `@exactly(n)` | n | n |
| `@at_most(n)` | 0 | n |
| `@at_least(n)` | n | unbounded |
| `@between(lo,hi)` | lo | hi |

Use at most one count annotation per parameter. The default permits zero
or more calls. Bounds are nonnegative integer literals through 4294967295,
with lo no greater than hi. Use `@never` for exact zero. Empty, conflicting,
duplicate and unknown annotations are errors. A start spends permission
before body entry even if the body fails. Minimum successes are required
on every successful return, including an implicit void return.

## Ordering and joint outcomes

`@after(a)` on b requires prior successful completion of a before each
start of b in this activation. `@before(b)` on a describes the same edge.
An edge does not require either callback to run. Use a count to impose that
obligation. Arguments are evaluated before call entry. A dependency on an
unknown parameter or on the same parameter is invalid.

```atto
fnc process(@once Fnc prepare, @once @after(prepare) Fnc execute): void {
    prepare!;
    execute!;
}
```

### Completion of a named initializer

In the closed scalar profile, `@after_init(prepared)` on a callback requires
the outermost local `val prepared` in that function to finish initializing
before every start. This is a local ordering constraint. It neither adds an
invocation nor changes the callback's bounds.

```atto
fnc apply(@once @after_init(prepared) Fnc<int,int> callback, int x): int {
    val prepared = x - 1;
    return callback(prepared) + 2;
}
fnc twice(int n): int { return n * 2; }
pub fnc main(): int { return apply(twice, 21); }
```

This returns 42. Replacing the body with `val prepared = callback(x);
return prepared;` fails with `E_CALLBACK_ORDER`. The initializer is still
running at call entry. If initialization traps, no later callback starts.
The same rule applies through a local callback alias and on early returns.
An optional callback may be skipped entirely.

Specify at most one initializer per callback. A missing or duplicate outer
binding, a nested-only binding or a `let` is an annotation error, even for
`@never`. Combine this constraint with `@after(a)` to require both events.
Each forwarding helper must satisfy its own initializer before delegating.
A matching name inside the callee cannot satisfy the caller's obligation.

### Joint outcomes

`@exactly_one_of(a,b)` attaches to a function and accepts two or more
distinct callback parameter names. Across the group at most one invocation
may start, and one must have succeeded on a successful return. Check the
group sum on each path before joining branches. Summing per-member minima
after a join loses the distinction between two alternatives and no calls.

```atto
@exactly_one_of(success, failure)
fnc choose(@optional Fnc success, @optional Fnc failure, int x): int {
    if x < 10 { return success(x); } else { return failure(x); }
}
```

`@noescape` prohibits retaining the parameter beyond its scope. `@serial`
prohibits overlapping calls. `@nonreentrant` prohibits recursive entry.
Keep public contracts in compiler interface metadata when supported.
Erasure requires a proof at the relevant boundary. This profile needs no
runtime reflection.

## First Rust/Wasm profile

One private braced implementation per source, with up to eight leading
callback parameters and optional forwarding helpers. Bare `Fnc` admits static zero-argument int or void and unary
int-to-int targets. Explicit `Fnc<int,int>` requires the unary signature.
Pass a named leaf function or its explicit `::ref`. The local extension also
accepts a nonescaping `val` expression lambda in `main` with zero or one
integer parameter. It may capture preceding integer literals bound by
`val offset = 1;`, `const offset = 1;` or `int @offset = 1;`. Bodies support a
restricted synchronous scalar subset, branches and explicit returns.
At the start of the annotated function, up to eight fixed local aliases
may refer to a callback parameter or an earlier alias. Every direct call
through an alias counts against the original parameter in this activation.
Order edges and joint outcomes use that same identity.

```atto
fnc apply(@once Fnc<int,int> callback, int x): int {
    val forward = callback::ref;
    if x < 0 { return forward(0); }
    return callback(x);
}
fnc twice(int n): int { return n * 2; }
pub fnc main(): int { return apply(twice, 21); }
```

Both paths call the callback once. Changing the last expression to
`forward(callback(x))` must produce `E_CALLBACK_MAX`. An alias cannot
escape, be reassigned or shadow another binding. Supplying the same
target for two distinct parameter roles remains unsupported.

A local lambda can receive an integer read from a caller's shared loan.
For example, `apply(double::ref, loan.value)` evaluates the field read
in the caller. The normal ownership checks still apply to that read.
A local lambda whose body refers to the loan itself cannot be lifted
into a scalar callback. This rule does not admit borrowed callback types
or extend loan lifetimes.

### Forwarding through a private helper

A helper can return another annotated function's result directly. The
callee must guarantee at least the helper's minimum successful calls and
permit at most the helper's maximum starts for each callback. For example,
an `@optional` helper may delegate to an `@once` implementation. Reversing
those contracts would allow a successful return without the required call.

```atto
fnc relay(@once Fnc<int,int> action, int value): int {
    return apply(action::ref, value);
}
fnc apply(@once Fnc<int,int> callback, int x): int {
    return callback(x);
}
fnc twice(int n): int { return n * 2; }
pub fnc main(): int { return relay(twice, 21); }
```

This returns 42. Changing only the annotation on `apply` to `@optional`
fails at the forwarding boundary, even if its current body always calls
the callback. The implementation must also satisfy its own declaration.

The Rust/Wasm forwarding profile accepts up to eight annotated functions
including the implementation. All use explicit `Fnc<int,int>` parameters,
one trailing `int` argument and an `int` result. A helper's return statement
passes every callback in the original order, by name or explicit `::ref`,
followed by the original scalar or its prepared value. Parameter names can differ.
Every declared order edge must be present on the corresponding callee
slots. A required joint outcome must cover the same set of slots.

Direct calls from `main` can enter the chain at any helper. Each chain
must reach the same checked implementation. Cycles, argument substitution,
aliasing two roles and escaping a helper are rejected. The compiler can eliminate
pure forwarding calls. Any scalar work must retain its evaluation order.

A helper may prepare its input with one immutable local and process its
result with one arithmetic operation. Both steps are optional. Each uses
checked `+`, `-` or `*` with a nonnegative signed 64-bit integer literal
on the right. The local must have a fresh name and be passed directly.

```atto
fnc relay(@once Fnc<int,int> action, int value): int {
    val prepared = value + 1;
    return apply(action::ref, prepared) - 2;
}
fnc apply(@once Fnc<int,int> callback, int x): int { return callback(x); }
fnc triple(int n): int { return n * 3; }
pub fnc main(): int { return relay(triple, 21); }
```

This returns 64. Evaluate the input once. Preparation runs from the outer
helper inward. If preparation overflows, the callback never starts. Result
processing runs in reverse order after a successful call. Overflow there
cannot undo a callback start or retry it. A trap in the callback skips
result processing, even when multiplication by zero would discard its
value. Minimum call counts apply on normal return.

### Counted loops in the Rust/Wasm profile

The checker follows each normal continuation of a counted loop. Every
iteration shares the enclosing activation's callback counts, ordering
prerequisites and terminal outcomes. Check a return inside the loop at
that exit. Only paths that reach the update enter the next iteration.
A skipped body contributes zero calls. The compiler still validates its
syntax and types.

```atto
fnc visit(@exactly(3) Fnc<int,int> callback, int x): int {
    val forward = callback::ref;
    for (let i = 0; i < 3; i++) {
        val y = forward(i);
    }
    return x;
}
fnc twice(int n): int { return n * 2; }
pub fnc main(): int { return visit(twice, 21); }
```

Changing the upper bound to 2 leaves the minimum unmet. Changing it to
4 exceeds the maximum on the fourth call. A trap inside a callback
terminates that path before its next iteration.

The implementation accepts a fresh mutable integer counter, a nonnegative
literal start, a strict less-than test, and a unit increment. A literal
upper bound permits up to 64 iterations per loop. Nested loops share
one analysis budget of 100,000 block and expression visits per template.
Exhaustion rejects the program with `E_CALLBACK_PROFILE`. These limits
bound compiler work. The emitted program retains the loops.

### Variable upper bounds

A distinct integer variable can supply the exclusive upper bound.
The checker considers zero iterations and each possible continuation.
A callback that can repeat on the back edge has no proven finite upper
bound. The checker repeats the body analysis with that bound widened,
checking every early return separately. It must show that the resulting
counts still fit the assumed interval. A return ends the activation and
cannot start a second iteration.

```atto
fnc first_or_default(@once Fnc<int,int> callback, int count): int {
    val forward = callback::ref;
    for (let i = 0; i < count; i++) {
        if i < 1 { return forward(count); }
    }
    return callback(1);
}
fnc twice(int n): int { return n * 2; }
pub fnc main(): int { return first_or_default(twice, 21); }
```

This returns 42. A count of zero takes the fallback and returns 2.
Replacing the early return with `val y = forward(count);` spends the
same permission on a repeatable path and fails with `E_CALLBACK_MAX`.
A prerequisite invoked only inside a variable-bound loop cannot prove
an `@after` obligation following the loop. It might never have run.

Counter mutation, arbitrary bound expressions, break and continue are
outside this profile. Branches are checked conservatively without inferring
relationships between the induction variable and a branch condition.

General escaping closures, recursion, indirect calls, suspension, handlers,
aliased roles, public interface export and arbitrary user attributes
are outside this profile. Other backends and Mini require separate tests.
