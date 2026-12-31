# Custom matcher Pattern descriptors — proposed staged contract

Status: draft, stacked on #469. No final ABI or unrestricted callable admission.

## Syntax and distinction

```atto
const Pattern p = match |x| -> x eq 5 || x eq 7;
const Pattern[] ps = [on 1, p, is int];
```

In a descriptor initializer, `match` introduces a matcher predicate, not a value-producing match expression. The initial executable profile admits precisely a single inferred i64 lexical parameter, followed by one to 64 exact signed-i64 literal equalities joined by logical OR. Both eq and == are accepted. Duplicate alternatives fail closed in this profile; alpha-renaming is immaterial. No free names, calls, arbitrary arithmetic, other operators, captures, allocation, suspension or implicit conversion. This is a compile-time descriptor that lowers to the existing scalar membership predicate, with no guest closure object. Bare named/indexed descriptors consume the existing direct Pattern grammar. Do not parse match followed by a type name as implicit construction.

Future forms (not yet admitted):

```atto
match predicate_function
match matcher_instance
match |x| -> x > 100
```

An object matcher requires a resolved instance implementing the typed Matcher<T> contract; a class name alone is not an instance. A callable must accept a read-only borrow (or a proven Copy scalar value), return bool, and have validated effects and lifetime. Name resolution, overload resolution, borrow authority, and callable identity precede descriptor formation. No implicit coercions, dynamic lookup by strings, reflection, or hidden construction. No escaping mutable borrows. A descriptor cannot outlive captured borrowed data. Captures require explicit contextual storage and lifetime analysis. Restricted no-alloc / hard-real-time profiles must prove bounds, non-suspension, non-allocation and admissible effects, including callees. Purity does not imply totality. Unproven termination, panic, throw or raise cannot be assumed false or silently caught. General effectful matchers are outside this proposal. A future Matcher<T> interface method is `matches(borrow! T value): bool`, subject to ordinary language type/effect checking.

`is Foo`, `implements Bar`, and `extends C` are separate nominal predicates: is uses specified type compatibility, implements uses validated interface conformance, extends tests a nominal ancestry relationship (strict vs reflexive needs an explicit spec decision). None calls arbitrary matcher behavior. These nominal forms are not newly implemented by this slice.

## Evaluation and admission

Subject evaluated once. Matchers evaluated at most once per reached arm, in explicit priority order for `match first`; guard only after predicate true. No later arm evaluation after selection or error. Ordinary disjoint match uses conservative may-match/must-select proof; opaque matcher is unknown, never contributes guaranteed coverage. Unknown overlap is not silently ordered. Explicit first permits possible overlap, with terminal fallback and existing proven-dead policy. A matcher descriptor never injects lexical names into an arm. The initial closed equality union can reuse existing exact membership coverage rules; it is not an arbitrary predicate call.

## Verification and parity

JS and LLVM initial compiler candidates implement only the closed equality union. All other independent lanes remain NOT_EXECUTED until actual compiler execution. The SMT model verifies the bounded finite i64 predicate/branch equivalence and an abstract opaque matcher scheduling gate. It does not prove the actual compiler, arbitrary predicate termination, physical pin release, or closure storage safety. Named functions, instances, general closures, and full cross-backend integration need separate gates.
