# Decision 2026-12-22 — Arithmetic: checked per type

**Status:** Normative from 2026-12-22. Ratifies and extends the
2026-11-23 checked-integer decision in
[`spec/17-primitives-and-core-types.md`](../spec/17-primitives-and-core-types.md).
Closes open questions S-24 and S-25.

## Rule

| Type | Arithmetic | Overflow / zero behaviour |
| --- | --- | --- |
| `int` (signed 64-bit) | Checked | Overflow, division by zero, and `INT_MIN / -1` are ordinary typed guest errors (`ArithmeticOverflowError` / division error), catchable by `try/catch` or `trap!`. Never silent wrapping. |
| Sized integers (`i8`, `i16`, `i32`, `u8`, `u16`, `u32`, `u64`, …) | Checked, real range-enforced types (not aliases of `int`) | Out-of-range result is the same ordinary guest error. |
| `float` / `double` (IEEE 754 binary32/binary64) | IEEE 754 | Overflow yields ±infinity; division by zero yields ±infinity or NaN per IEEE. Floating arithmetic never raises an arithmetic error. |
| `decimal` / fixed-point | Exact, per `language/numeric-semantics-v1.md` | Overflow and division by zero are ordinary guest errors. |
| Bitwise (`&`, `|`, `^^`, `~`, `<<<`, `>>>`, `ashr`) | Two's-complement bit operations | Shift counts outside `0..63` are ordinary guest errors, not masked. Bitwise ops never raise overflow errors. |

## Division

- `int / int` truncates toward zero and returns an `int` (decided
  2026-11-23; S-25 closed). Explicit floating operands select floating
  division.
- `int % int` has the sign of the dividend (truncating remainder).
  Division and remainder by zero are ordinary guest errors.

## Wrapping

Wrapping is never implicit. A backend that cannot emit the checked
guest-error path for an operation must reject the program at compile
time; it must not silently wrap, saturate, or trap with a host exception.

## Conformance

Obligations: `conformance/negative/` cases `arith-overflow-int`,
`arith-div-zero`, `arith-int-min-div-neg-one`, `arith-shift-count`;
positive obligations in `conformance/arithmetic-v1.json` (to be added
with the Phase 2 parity harness). Guest execution on at least two
independent backends is required before any backend claims this decision.
