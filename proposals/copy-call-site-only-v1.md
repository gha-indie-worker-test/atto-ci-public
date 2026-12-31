# Call-site-only `copy!` / `copy!!` — no copy formals

Status: **Draft proposal; NOT_EXECUTED.** Ratifies and clarifies existing
contracts in `language/implicit-argument-borrow-v1.md`,
`language/callable-invocation-intrinsics-v1.md`,
`language/copyable-ownership-v1.md`, `spec/04-ownership-and-memory.md` and
`spec/16-lexical-and-grammar-reference.md`. No new grammar, keyword, or
formal mode is introduced.

## Decision

`copy!` and `copy!!` are **call-site unary operators only**. They are never
formal (parameter) qualifiers.

```atto
// REJECTED — not grammar. There is no `copy!` formal.
fnc process(copy! Point p) { }

// Call-site only. Same checked plan as the direct call, conditional on
// a matching verified signature and permissions:
process(copy! p);
process.call(copy! p);
```

The `.call` spelling reuses the ordinary call-item parser and ownership
checker (`language/callable-invocation-intrinsics-v1.md`): the checked
plan, evaluation order, loan duration, and cleanup must be identical to
the direct call. The bare form (`process.call copy! p;`) is subject to
the same grouping/arity rules as other bare invocations; a qualifier
never grants extra authority.

The ownership modes already specified are:

| Formal | Meaning |
| --- | --- |
| `Foo f` | Read-only scoped loan (default for nonprimitive formals) |
| `mut Foo f` / `mut! Foo f` / `borrow! mut Foo f` | Exclusive mutable loan (`mut!` is a spelling alias of `mut`) |
| `borrow! Foo f` | Read-only scoped loan (explicit spelling) |
| `take! Foo f` / `move! Foo f` | Consuming formal; ownership transfers at entry (`move!` is a synonym of `take!`) |
| `Borrow<T> f` | Read-only, lifetime-constrained loan spelling |
| `rebind` (with `mut`) | Local binding may be reassigned with `set f <- e;`; grants no referent or caller write-back authority |

This table covers ownership modes only. Binding qualifiers
(`val`/`let`/`const`/`final`) and optionality/omittability (`T?`,
`T name?`) are orthogonal and do not change the ownership mode.
`rebind` is a binding permission, not an ownership mode, and does not
create a by-value formal.

## Call-site semantics

`process(copy! p)` / `process.call(copy! p)`:

1. Evaluate `p` exactly once.
2. Make a fresh **shallow** root (`copy!`) or a fresh **deep graph**
   (`copy!!`), subject to the `Copyable` / `DeepCopyable` witnesses.
3. Lend that temporary root to the callee as an ordinary non-owning
   formal. The caller keeps its owner, unchanged.
4. The callee may not retain, escape, return as an owned value, move,
   or drop the temporary. On normal or exceptional completion the loan
   ends and the temporary owned root is cleaned up exactly once; a
   verified borrowed result that keeps a loan alive must keep its
   owner and lifetime alive accordingly — no dangling temporary may
   escape. Nested references in a shallow copy may remain aliased
   only where proven transitively read-only.
5. A backend may physically pass a pointer to the *new* root, but the
   logical owner and lifetime stay separate from the original.

`copy!` / `copy!!` at the call site therefore do **not** transfer
ownership to the callee, and do not mean "duplicate the pointer".

Exceptions and non-goals:

- `copy!` / `copy!!` of a `Pointer<T>` reject, even when the pointee
  type has copy traits (`language/checked-handle-call-loans-v1.md`).
- For intrinsic scalar `Copy` values, passing the result of `copy!`
  is ordinary value passing; it manufactures no heap root or identity.
- A `copy!` / `copy!!` temporary is not an actor message, FFI payload,
  or deferred-callback capture. Transfer across those boundaries
  requires the separately verified transfer contract for that
  boundary, not a call-site copy.
- Formatter: one ASCII space after the complete bang suffix
  (`copy! p`, `copy!! p`); `copy!!` is parsed as one operator by
  maximal munch, never as `copy!` plus logical NOT.

## `take!` formals do not accept bare copies (phase 1)

An explicitly consuming `take! T` formal does not accept bare
`copy! foo` or `copy!! foo` rvalues. Bind a named owner first, then
transfer it:

```atto
val clone = copy!! p;
consume(take! clone);   // matching `take! T` formal
```

`consume(copy! p)` and `consume(take! (copy! p))` are rejected in
phase 1: the grammar admits only named live owning places as `take!`
operands. This is intentional and must not be "fixed" by silently
interpreting a copy as a borrow or a transfer.

## Qualification

Positive and negative fixtures, executed as compiled guests on at
least two backends, for both `process(copy! p)` and
`process.call(copy! p)`:

- Caller owner still live and unchanged after the call; callee
  observed the fresh root. Root identity and write isolation differ
  observably from `process(p)` (borrow) and `process(borrow! p)`.
- `copy!` formal declaration rejected as a **grammar** rejection
  (it is not a formal qualifier at all), with no emitted artifact.
- Bare `copy!` / `copy!!` rvalue passed to a `take!` formal rejected;
  named-owner-then-`take!` accepted.
- Callee attempting to escape, return as owned, move, or retain the
  temporary rejected; temporary root cleaned up exactly once on
  exceptional completion.
- Shallow copy with unproved mutable aliasing rejected; deep copy
  preserves internal alias/cycle topology.
- `copy!` of a `Pointer<T>` rejected; scalar `Copy` result passes by
  value with no heap root.
- Direct call and both `.call` spellings (parenthesized and bare)
  produce the same checked plan on the same pinned compiler tree.

Exact-diff reconciliation and executable qualification outstanding.
NOT_EXECUTED. AI attribution: Muse Glimmer 1.5 (local).
