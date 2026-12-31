# Extension methods v1

**Status: PROPOSED / NOT_EXECUTED.** Source-language design only. No parser, checker, backend or guest execution is claimed. Tracked as S-69 in [open questions](../spec/12-open-questions.md) and as feature F12 in the [full-AOT feature matrix](../language/full-aot-feature-coverage-v1.md).

## 1. Motivation

Code often needs a small operation on a type it does not own, such as `int`, `string` or a struct from a dependency. A free function works, but reads inside out when calls are chained and is hard to discover from the value.

An extension method is a **static function with method-call syntax**. It never changes the receiver type. This is the Kotlin and C# model, not Ruby or JavaScript monkey patching.

```atto
// ints.atto
pub extension mtd (int self) is_even(): bool {
    return Integer.rem(self, 2) == 0;
}
```

```atto
import extension is_even from "./ints.atto";

pub fnc main(): int {
    val n = 42;
    if n.is_even() { return 1; }
    return 0;
}
```

`n.is_even()` elaborates to a direct call of the function declared in `ints.atto`, with `n` as its first argument.

### Relationship to existing rules

- [Out-of-line receivers](../language/out-of-line-receivers-constructors-and-state-v1.md) stay closed. `mtd (int self) ...` without `extension` is still an attachment to a built-in type and still rejects. An extension is not an attachment: it adds nothing to the owner's method table, layout, descriptor or namespace closure.
- [Collection subtypes](../language/collection-subtypes-v1.md) remain the way to define a new nominal type with its own methods.
- [Typeclass witnesses](typeclass-associated-types-v2.md) already forbid extension-method fallback. This proposal keeps that rule.

## 2. Grammar

```ebnf
extension_decl = [ "pub" ], "extension", "mtd", "(", extension_receiver, ")",
                 callable_name, parameter_list, result, body ;
extension_receiver = receiver_type, "self"
                   | "self", ":", receiver_type
                   | "mut", "self", ":", receiver_type ;
import_kind = (* existing kinds *) | "extension" ;
```

- Parameters, result spellings and bodies are those of an ordinary `mtd`. Names are `snake_case`.
- Extensions are declared at file, namespace or module level only, never inside a class, actor or callable body.
- The receiver must be written out. The owner-only form `mtd (Foo)` is not admitted here.
- `extension` is **contextual**. At declaration level it is a modifier only when `mtd` follows, after an optional `pub`. Elsewhere it remains an ordinary identifier, so the `extension()` path API in [hosted async HTTP/FS](../language/hosted-async-http-fs-v1.md) is unaffected.
- After `import`, `extension` is a kind only when followed by an identifier, `(` or `[`. `import extension from "./x.atto";` keeps its [static imports v2](../language/static-imports-v2.md) meaning: import the namespace named `extension`.
- `import extension a, b as c from source;` and the existing mixed and grouped import forms work as for other kinds.
- The formatter emits `pub extension mtd (T self) name(...)`, or `(mut self: T)` for a mutable receiver, and never adds or removes `extension`.

## 3. Declaration rules

**D1. Receiver type.** After transparent aliases are resolved, the receiver must be one of: a built-in scalar, `string`, or a non-generic struct, class, enum or record. Everything else rejects with `E_EXTENSION_RECEIVER`, including interfaces, traits, structural shapes, type parameters, generic types (even fully applied), `Option`, `Result`, callables, `ActorRef`, `ActorMail` and actors.

**D2. Types you own.** If the receiver is declared in the same namespace, reject with `E_EXTENSION_OWNED` and suggest an ordinary `mtd`. There is one way to write a method on your own type.

**D3. One name, one extension.** A namespace may declare at most one extension or free function with a given name. A second one rejects with `E_DUPLICATE`, even for a different receiver or arity. The qualified call in C5 is then never an overload on a primitive type, which [chapter 27](../spec/27-aot-overloads-nested-and-binary-patterns.md) does not allow.

**D4. No shadowing.** If the receiver type has a field or method with the same name that is accessible from the declaration, reject with `E_EXTENSION_SHADOWS_MEMBER`. Arity and signature do not matter. Inherited members count.

**D5. No added authority.** The body sees only what a free function in the same place could see. It gets no access to private members, guarded state or construction. An extension cannot declare fields, constructors, destructors, state or lifecycle hooks.

**D6. Reserved names.** `call`, `apply` and compiler-owned hooks such as `init` and `receive` reject with `E_EXTENSION_SHADOWS_MEMBER`.

**D7. Visibility.** Extensions are private to their namespace unless marked `pub`. A public signature may not expose a less visible type.

## 4. Import and activation rules

**I1. Named import only.** An extension is active in the namespace that declares it and in files that name it with `import extension`. Nothing else activates one: not a namespace import, `import * as`, a transitive dependency, a manifest entry or the automatic prelude.

**I2. Re-export.** A package may re-export an extension through [declarative exports](../language/declarative-exports.md). The consumer must still import it by name. Its identity remains that of the original declaration.

**I3. Conflicts reject at import.** Active extensions are keyed by receiver type and local name. If two different declarations share a key, reject with `E_DUPLICATE`, whether or not the method is called. Import order never decides. Importing the same declaration twice under one name follows the existing duplicate-import rule.

**I4. Aliases.** `import extension is_even as even from ...` activates only `even`. Rules D4 and D6 are checked again for the local name, from the importing file.

**I5. Separate table.** Imported extension names do not enter the value or function namespace. `is_even(42)` does not resolve because of an extension import. Importing the same name for two different receiver types is legal.

Importing a non-extension with this kind, or an extension with `import fnc`, rejects with `E_IMPORT_KIND`. Missing and private names use `E_UNBOUND` and `E_PRIVATE`.

## 5. Call resolution

For `receiver.name(args)`:

**C1.** Type the receiver and find its canonical static type, before monomorphization.

**C2.** Look up accessible members of that type. If a member called `name` exists, only members are considered. A failed member call reports its own error and **never falls back** to an extension.

**C3.** Otherwise look up an active extension for exactly that receiver type and name. If there is none, report the ordinary unknown-member error. The diagnostic may suggest an import from a direct dependency.

**C4.** The match is exact. There is no numeric conversion, implicit upcast, structural match, dereference, or lifting through `Option` or `Result`. An extension on `Base` does not apply to a value whose static type is `Derived`; view it as `Base` explicitly. Inside `fnc f<T>`, a `T` value never gains extensions from a later instantiation.

**C5.** An extension can also be called without importing it as an extension, through its namespace, with the receiver as the first positional argument:

```atto
import namespace ints from "./ints.atto";

fnc check(int n): bool {
    return ints.is_even(n);
}
```

For a `(mut self: T)` extension the qualified call passes `mut value`, and method syntax requires the same writable authority.

Both spellings produce the same typed call. The qualified form is also the way out when a new member collides with an extension name.

**C6.** Parentheses are required in v1. An uncalled reference such as `n.is_even` rejects with `E_UNSUPPORTED`; use a lambda.

**C7.** Dispatch is static. There is no virtual slot, `super`, runtime name lookup or reflection entry, and class proxies do not intercept the call.

## 6. Conformance and coherence

An extension never helps a type satisfy an interface, trait, typeclass, comparison protocol, structural shape or `requires` clause. It is ignored by equality, ordering, hashing, copying, dropping, sendability and serialization.

Without this rule, two packages could give the same key type different equality or hashing, and a map shared between them would be corrupted. Conformance needs a coherence rule; extension methods do not, because each file names the function it uses.

## 7. Ownership, effects and evaluation

- `(T self)` takes the ordinary readonly receiver loan. `(mut self: T)` takes an exclusive loan and is admitted only for structs and classes. On scalars, `string`, enums and records it rejects with `E_EXTENSION_RECEIVER`.
- Consuming receivers are deferred. v1 has no form that moves `self`, so method syntax never hides a move.
- The receiver is evaluated once, then the arguments once in source order. Defaults, named arguments, borrow conflicts and escape checks are those of the equivalent free function.
- Thrown errors, suspension and other effects are part of the signature and are checked at the call. An extension cannot suspend, throw or require a capability invisibly.

## 8. Actors, cancellation and failure

Actors and `ActorRef` cannot be receivers. A call such as `worker.do_work()` would look like synchronous access to an actor, which S-57 rejects.

Inside an actor, extensions on ordinary values follow the free-function rules. They gain no access to sealed state and create no turn, mailbox entry or suspension point of their own. Cancellation, panics and unwinding behave as in the equivalent direct call.

## 9. AOT, linking and rebuilds

- Lower each call to a direct call, or inline it. No wrapper, closure or allocation is needed for the call itself.
- The symbol key contains the package identity, namespace, callable kind, receiver identity, name and generation where applicable. It must not collide with a member or free-function key.
- Unused extensions can be removed after they are checked.
- The compiler must record **negative lookups**. A successful extension call depends on the receiver having no accessible member of that name. Adding such a member must invalidate every unit that declares, imports or calls a matching extension, or an incremental build could differ from a clean one.
- Already compiled code keeps the target it was built with. Hot loading does not re-resolve calls.
- No target restrictions are added beyond those of the extension's body. A backend without support must reject with `E_UNSUPPORTED` and emit no artifact.

## 10. Security

Named imports stop a dependency from quietly adding methods to values in another package. D5 prevents extensions from becoming a way around visibility, and I3 and C2 prevent import order or fallback from choosing a target. Tooling should show the resolved package and function at each call, since the call site alone does not.

## 11. Costs and alternatives

**Adding a public member can break callers.** Under D4 and I4, a new member that matches an extension name is a compile error for users of that extension. Kotlin lets the member win silently, which keeps code compiling but can change what it does. The language owner chose the visible failure on 2026-12-25. The fix is an import alias or the qualified call.

| Alternative | Why not in v1 |
| --- | --- |
| Free functions and pipelines only | Remains valid, and is the fallback if this proposal is declined |
| Allow `mtd (string self)` on any type | Breaks closed namespace completion and the nominal owner rules |
| Treat every function `f(x)` as callable `x.f()` | Any imported function could become a method, so adding a function could change member lookup |
| Activate extensions with a namespace import | Hides which methods an import adds |

## 12. Diagnostics

| Code | Meaning |
| --- | --- |
| `E_EXTENSION_RECEIVER` | Receiver type or receiver mode is not admitted |
| `E_EXTENSION_OWNED` | Receiver is declared in the same namespace; use `mtd` |
| `E_EXTENSION_SHADOWS_MEMBER` | Name matches an accessible member or a reserved name |

These three are new. Other failures reuse existing codes. Diagnostics must point to both declarations in a conflict and must not reveal inaccessible members.

## 13. Test plan

The [target fixtures](../tests/fixtures/extension-methods-v1/README.md) cover the core accept and reject cases. They are authored source, not evidence. Before any backend claims support it also needs to show:

1. Parser and formatter round trips, including `extension` as an ordinary identifier and an imported namespace of that name.
2. Identical typed calls and guest results for the method and qualified spellings.
3. Rejection in the intended phase with no artifact emitted.
4. Receiver and argument evaluation order and counts, plus loan release on normal, throwing and cancelled exits.
5. The same result when files, declarations and imports are reordered.
6. Matching incremental and clean builds after a conflicting member is added.
7. The same accept, reject and guest results on every backend that claims support.

## 14. Decisions

**Decided by the language owner, 2026-12-25:**

1. A collision between an extension name and an accessible member is a compile error (D4, D6, I4). It is not a warning, and the member does not silently win.
2. The declaration spelling is `pub extension mtd (T self) name(...)`, with `pub` optional and the other receiver forms in section 2 unchanged.

These settle those two points only; the rest of the proposal remains PROPOSED.

**Open:** after v1, which should come first: generic receivers such as `List<T>`, consuming receivers, or uncalled method references?
