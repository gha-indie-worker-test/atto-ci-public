# Import selectors v1

**Status: PROPOSAL, 2026-12-29.** Nothing here is implemented or qualified yet.

This document extends the import forms of [static imports v2](static-imports-v2.md). Where a package may come from is in [package sources and authority v1](package-sources-and-authority-v1.md).

## 1. Aliased wildcards

### Syntax and resolution

- `import * as foo from pkg '@org.foo.bar';` binds the entire visible public export surface of the canonical resolved package under the local qualifier `foo`.
- `import foo.* as f from pkg '@org.foo.bar';` binds the public members of the exact named namespace or module `foo` under `f`. If both kinds match, reject ambiguity and require an explicit kind.
- `import namespace foo.* as f from pkg '@org.foo.bar';` and `import module foo.* as f from pkg '@org.foo.bar';` explicitly select the declaration kind. Dotted module names are exact logical names, not nested modules or filesystem paths.
- Prefer `import namespace foo as f from pkg '@org.foo.bar';` or `import module foo as f from pkg '@org.foo.bar';` when qualified access to the named declaration is sufficient. Wildcard views expose visible exported members, not private implementation details.
- Reject unaliased wildcard imports, including `import * from pkg '@org.foo.bar';` and `import foo.* from pkg '@org.foo.bar';`. No implicit injection into lexical scope. Reject conflicting local aliases; no silent shadowing or kind fallback.

### Identity and execution

Resolve the package using the canonical dependency graph and enforce all visibility and re-export rules. Wildcards cannot expose private declarations, bypass dependency authorization, or recursively expose non-exported dependencies. Preserve canonical declaration/type identity across explicit and wildcard imports. Aliases are compile-time qualified bindings, not runtime package objects. Importing a wildcard does not by itself require copying instructions, emitting unreachable code, allocating a runtime object or initializing every module; preserve existing initialization and side-effect contracts. All execution remains AOT.

### Tests

Test whole-package alias, selective namespace/module alias, explicit-kind disambiguation, exact dotted names, private-member rejection, unaliased wildcard rejection, alias collisions, non-exported dependencies, canonical identity across import forms, and incremental invalidation when public export surfaces change. Test that unused imports introduce no additional runtime initialization beyond existing language contracts. Audit existing grammar and member access conventions before implementation; qualify all Tier-1 backends. Related conformance issue atto-lang/atto-platform-conformance#2430.

## 2. Modules of another package

`import module bar.foo from pkg '@org.baz.bar';` resolves the exact declared module name `bar.foo` in the resolved package `@org.baz.bar`. The package and module names are independent. No automatic prefixing, stripping, filesystem translation, parent module requirement, nesting, or prefix-based visibility is permitted. A package may define `storage`, `utilities.parser`, and `bar.foo` independently. The resolver selects the declared locked dependency before the compiler looks up the exact module and checks visibility.

Canonical module identity includes resolved package identity and full declared module name. Equal module names in distinct packages are distinct; repeated imports of the same canonical module do not duplicate types or static state. Local binding collisions require explicit disambiguation. Proposed alias syntax (subject to existing grammar audit): `import module parser as bar_parser from pkg '@org.baz.bar';`. Aliasing changes only the local binding, not canonical identity.

Explicit declaration-kind imports must resolve only that kind; namespace, class, struct, trait and interface imports retain their distinct semantics. No fallback to another kind or package. Preserve std/pkg separation and AOT compilation.

Acceptance: exact dotted and single-segment module imports; unrelated package/module prefixes; absent parent module; same module name in two packages; alias collision handling; reject missing exact module, private module, implicit prefix stripping, filesystem traversal and wrong declaration kind. Qualify all Tier-1 compilers and incremental dependency tracking. Alias grammar and binding conventions must be reconciled with existing specification before implementation.

## 3. Singular and plural kinds

Accept singular and plural kind keywords in import selector context only. Both spellings normalize to the same semantic kind, independent of selector count. Support module/modules, namespace/namespaces, class/classes, struct/structs, trait/traits, impl/impls, interface/interfaces, actor/actors, enum/enums, type/types, fnc/fncs, const/consts. No change to declaration keywords. Additional kinds require canonical declaration identity and export semantics.

Examples:
```atto
import actor worker from pkg '@org.foo.bar';
import (interface parser), (trait f, a, z), (impl f), (actor x) from pkg '@org.foo.bar';
import (interfaces parser), (traits f, a, z) from pkg '@org.foo.bar';
```

The mixed example has two default bindings named f. It must parse as valid grammar but must be rejected for duplicate binding unless an explicit alias disambiguates, e.g. `(impl f as f_impl)`. Do not relax collisions or kind checking. An impl import selects an explicitly named, exported implementation identity; do not infer arbitrary anonymous implementations, activate implementations implicitly, or bypass coherence/visibility rules. Resolve canonical impl naming and activation semantics before enabling executable linking.

All source domains and grouping forms share this normalization. atto-format.rs may standardize spelling; recommended default singular for one selector, plural for multiple selectors of the same kind, with round-trip AST equivalence and idempotence. The compiler accepts either regardless of formatting. Add positive and negative conformance for all kinds, aliases, duplicates, kind mismatches, private exports and impl coherence. No claim of implementation or backend qualification.

## 4. Dotted module names

Support logical dot-qualified module names, e.g. `define module com.example.database { }`. Modules remain non-nested. Prefixes need not exist and confer no visibility or implicit imports. Module identity is scoped by package identity, independent of source paths. Preserve canonical block syntax when integrating grammar.
