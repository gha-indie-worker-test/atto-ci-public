# Checked replacement of an owned array slot (v1 proposal)

**Status: proposed portable target; NOT certified on any backend.** Two points are [open](#open-questions) and are not decided by this document. It complements the [collection storage contract](collection-storage-contract-v1.md), under which `Array<T>` has a fixed extent and checked, exclusive element writes.

## Replacement

For an owned mutable `Array<T>`, `array.set(index, value)` replaces exactly one existing element. It does not grow the array, append, or shift other slots. An out-of-range index fails before writing any slot; an index equal to or above the length is always out of range, and negative indexes are an open question below. The checker enforces exclusive receiver access and the formal's existing copy/take policy. For a move-only value, the explicit source move is `array.set(index, take! value)`.

The replacement transfers the admitted new value into the array's owning region and retires the previous owned payload exactly once. Any failure after argument evaluation must clean already-transferred temporaries through the existing abort/unwind rules; it must not leak or partially overwrite an old slot. No live borrow or read projection into the replaced slot may escape the operation's permitted lifetime. Failed bounds or ownership proof cannot manufacture a dangling alias. Repeated replacement of a bounded ring must reclaim retired payload bytes rather than retaining an unbounded append-only history.

## Open questions

1. **Negative indexes.** [Collection slices](collection-slice-spread-v1.md) section 2 normalizes `-len <= i < 0` for `a[i]`, while [safe collection access](safe-collection-access-target-v1.md) treats every negative index as out of range for `get` and removal. Neither names `set`. Until this is decided, portable source must not pass a negative index to `set`, and a backend must fail closed rather than write a slot it cannot justify.
2. **Result.** This document does not fix the result type. [Map mutation](map-mutation-api-v1.md) returns the prior value from `Map.set` as an `Option<V>` in its first profile and makes `m[k] = v` the discarding form. The native candidates give `Array.set` a `void` result and retire the prior value. Until this is decided, portable source must use `set` only as a statement whose result is not consumed. Whether `a[i] = v` is the same operation is part of this question.

## Acceptance

Require actual compiled guests for valid fixed-size replacement, move-only replacement, repeated eviction with bounded retained payload, a bounds failure that leaves every slot unchanged, and an overlapping-borrow compile-time rejection. Each backend reports its own status against exact source, compiler and runtime commits. In [atto-platform-conformance#2479](https://github.com/atto-lang/atto-platform-conformance/pull/2479), `string-scalar-snapshot-v1` performs one in-range replacement of an `int` slot. None of the other cases above is covered there; they are **NOT_EXECUTED**.
