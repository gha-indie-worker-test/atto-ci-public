# Pair-key named argument expansion v1

Status: owner-directed syntax and semantics; TARGET_NOT_EXECUTED. Static-key admission below is a conservative AOT implementation boundary, not a claim of compiler support.

## Meaning

```atto
const x := 5;
const y = a := 5;
foo(:y, :x); // equivalent binding: foo(a: 5, x: 5)
```

For a caller-scoped identifier p at an immediate call item, resolve its binding and authenticated nominal type before resolving target slots:
- Non-Pair value: bind the identifier's lexical spelling to the entire ordinary value.
- Pair<V> value: bind the statically proven exact string key to the payload of type V. A runtime-computed or unproved key is rejected, even if its runtime value might match a formal. No fallback to the variable spelling.
- Do not classify by fields, spelling, expected target type or overload selection. Entry, Record, Tuple and structural lookalikes retain whole-value lexical pun semantics. Generic operands require a resolved instantiation/type proof; unsupported classification fails closed.

Normal positional p and explicit label: p pass the entire Pair. No ordinary call, assignment, return, Tuple apply or Record capture/spread is implicitly unwrapped. Pair expansion is one level and one slot: a nested Pair payload is not recursively expanded. Explicit label: p.value can instead supply the checked payload under an arbitrary valid formal label. Existing := declaration and Pair expression grammars remain unchanged.

## Static key and ownership

The key belongs to the constructed Pair, not the lexical storage name. Aliasing and rebinding retain only provable current key facts; joins with different keys are unproved. Same-key joins may retain the key if all reachable inputs are proved. A key must satisfy the ordinary parameter identifier policy and match a unique statically resolved formal exactly; never trim, case-fold, normalize, stringify, or inspect runtime keys to choose a slot. No reflection, dynamic dictionary, or JIT required. Duplicate Pair-key, lexical, explicit and positional collisions reject before emission; labels do not introduce new overload identity. No implicit copy, move, borrow, or extension of a loan. Check the payload projection with the existing receiver/ownership rules; unsupported non-Copy extraction rejects. An unbound, moved or inaccessible Pair must not be read. Evaluate each actual/receiver once in source order, then reorder checked temporaries to ABI slots. Do not reevaluate the original Pair initializer or construct a fresh Pair.

## Frontend and formatter

Retain an unresolved pun node or equivalent information until lexical/type/key resolution. Lower non-Pair puns through the existing named binder; Pair puns use a checked payload projection and a proven key. Do not erase the source distinction at parse time. A profile without Pair expansion must reject known/possible Pair operands at this syntax, not silently lower as lexical labels. The formatter cannot turn explicit x: x into :x unless the operand is proved non-Pair. Even same-key Pair x := 5 must remain whole-valued in x: x. Preserve :p rather than synthesizing literal key/payload expressions. This supersedes the earlier lexical-only immediate call pun rule; Record literal capture and explicit grouped Record arguments are unchanged.

## Test obligations

Test name-derived Pair, renamed alias, constructor literal, static factory key, same-key and differing-key joins, changed key after rebind, unknown or invalid key, collisions between Pair and explicit/positional/plain puns, ordinary whole-Pair passing, nested Pair payload, non-Copy ownership failures, formatter semantic round trips, target slot/source order, and no emitted artifact on rejection. Reference checks prove only their bounded abstract model; production backend parity requires real typed guest execution.
