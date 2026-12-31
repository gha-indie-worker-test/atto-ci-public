# Invariant-bearing open Map schemas v2 (candidate)

Extends behavior-only phase 1 (#313); does not retroactively authorize unrestricted mutable base views. Reconcile Java #607/#776 and their Option presence semantics before implementation.

```atto
define class Person<infer T> extends Map<string, T> as
    key "foo-five": int = 5;
    key "bar-yes": bool = true;
    key ...: string;
end

type PersonShape extends Map<string, infer T> = {
    "foo-five" => int,
    "bar-yes" => bool,
    ... => string,
};
```

Map literals use braces with entry arrows. Record literals use .{} or {||}; do not reintroduce ~map or ~set.

## Candidate rules

* The schema is metadata, not physical instance fields. Normalize decoded key identity before rejecting duplicate declarations. One rest declaration maximum. Literal key lookup chooses the exact declared type before rest; unknown key uses rest. Type-level values are types, not singleton constants; default expressions are checked separately.
* Infer T once per declaration/specialization as the normalized join of stored declared value types and rest type. Any absorbs; Never is bottom. If rest is omitted, candidate default is the join of declared stored types (open homogeneous-union tail); explicitly use Never for closed or Any for unrestricted. This default is proposed, not independently approved.
* Preserve earlier Option presence convention: outer Option on a key declaration denotes optional presence, nested Option remains a stored value. A non-Option declaration denotes required presence, with constructor initialization or a validated default. get always returns Option<stored type>; bracket lookup returns stored type or explicit missing-key failure. Inference includes stored types, not presence wrappers. Required keys cannot be removed or taken; clear must reject when required keys exist. Defaults evaluate per construction, not shared mutable state.
* Dynamic reads return Option<T>; writes to unknown-at-compile-time keys must validate the actual decoded key and reified payload before committing. If the backend cannot perform this, reject with a capability diagnostic and no artifact. No implicit narrowing of Any.
* Disallow unrestricted mutable upcast and mutable slot escape; allow read-only base view if ownership and lifetime checks pass. All aliases, bulk updates, deserialization, mutation hooks, index writes, remove/take/clear and copy/move paths must preserve the schema and nominal identity. A mutable view with equivalent schema is a separate future capability. Validate the entire batch before publication or ownership transfer. Failed operations preserve state and ownership. Reject unsupported reification, cycles or budget exhaustion.
* User supplied U in Person<U, infer T> may define rest. T is compiler-derived, not supplied by caller. Reject cyclic inference, duplicate binders and unsupported union members. Normalize union order independently of source field order.

## Verification

Reference model covers finite tagged scalar states, required and optional keys, rest types, point/bulk mutations, deletion, clearing, read-union soundness and mutant counterexamples. It is host-only, not compiler guest evidence. Extend to read-only view capability enforcement, nested values, ownership/borrow lifetimes, hooks, concurrent updates, runtime schema identity, and actual compiler AST/type/IR refinement.

Backend acceptance: Java JVM/Graal Native Image, LLVM native, Rust, Wasm browser/Node, .NET NativeAOT, Forge, Cranelift and JS. Report parser-only, admission-negative, compiled guest, and model-only separately. Positive tests require real executable output; negative tests require precise diagnostics and no artifact. Pin compiler head and root tree; no zero-step success or stale SHA receipts. Alternate private carrier requires authorized destination, full root tree equality and destination-local token; no source secrets or cross-org checkout token. Independent review before merge.
