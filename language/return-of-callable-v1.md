# Static callable type projection (ReturnOf)

**Accepted implementation target; no backend certification.** Tracks #396.

```atto
fnc xyz(): int { return 42; }
denote type X = ReturnOf<xyz>;

const v = -> "foo";
denote type R = ReturnOf<v>;

denote type F = ((). -> String);
denote type S = ReturnOf<F>;
```

`ReturnOf<operand>` is a compiler-owned type projection, not a normal runtime
generic factory. Its operand denotes a uniquely resolved callable declaration,
a lexically visible callable binding, or a callable type. Resolve the operand
in its static scope and project the exact result component of its checked
callable signature. An operand identifier does not evaluate or read a value;
no call, initialization, capture construction, allocation, runtime reflection,
or code generation for the query itself is permitted. Ordinary visibility and
module rules apply. A query is valid only when its result can be established
statically and acyclically before ABI/layout computation.

Preserve result type identity, nested generic arguments, ownership and borrow
qualifiers, and actual Future/Task carrier. Do not project the awaited payload.
A return type query does not grant access, ownership, or suspension capabilities.
For a specialized generic callable, first resolve the explicit instantiation
using the existing generic rules. Reject unresolved generic parameters, ambiguous
overload sets (no arbitrary overload choice or union), noncallable operands,
call expressions as operands, type inference cycles, and ambiguous type/value
name resolution. A parameter of type Unit is not an empty parameter list.

The shared static callable descriptor should expose its parameter sequence,
result and effects to subsequent compile-time projections. Follow-on names
`ParametersOf`, `ParameterOf`, `TypeOf`, `ArityOf`, and `EffectsOf` remain
separately staged until their operand grammars, value/type kinds, tuple and
effect identities, and diagnostics are specified. In particular, an arity is
a compile-time integer, not automatically a type.

Backend admission requires real compiler tests for alias equivalence, inferred
lambda results, specialized callable result types, no invocation side effects,
visibility, ambiguous overloads, noncallables, cyclic queries, and AOT artifact
generation. No dynamic type metadata or managed-heap fallback is necessary.
